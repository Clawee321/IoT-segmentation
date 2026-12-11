"""Scenariusze wbudowane: każdy profilowany pod jeden problem (docs/model.md §8).

dom_rodzinny – NAS jako droga do Rdzenia i dostęp zdalny (scenariusz referencyjny), kawalerka – jedna sieć IoT,
mieszkanie_zigbee – hub i najsłabsze ogniwo.
"""

from __future__ import annotations

from dataclasses import replace

import pytest

from engine import analyze, load_scenario

from .conftest import SCENARIOS

ALL = sorted(p.name for p in SCENARIOS.glob("*.yaml"))
EXPECTED = ["dom_rodzinny.yaml", "kawalerka.yaml", "mieszkanie_zigbee.yaml"]


def load(name: str):
    return load_scenario(SCENARIOS / name)


def zones(an) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for r in an.devices.values():
        out.setdefault(r.zone, []).append(r.id)
    return out


def test_builtin_scenarios():
    assert ALL == EXPECTED


@pytest.mark.parametrize("name", ALL)
def test_scenario_loads_without_warnings_and_segmentation_helps(name):
    scn = load(name)
    assert not scn.warnings
    S = analyze(scn).summary()
    assert S["pairs"] <= S["pairs_flat"]
    assert S["core_reach"] <= S["core_reach_flat"]
    assert S["pairs"] < S["pairs_flat"] or S["core_reach"] < S["core_reach_flat"]


def test_scenarios_differ_in_router():
    assert {load(n).settings.iot_networks for n in EXPECTED} == {1, 2, 3}


# --- dom_rodzinny: NAS jako droga do Rdzenia, dostęp zdalny --------------------------------------------


def test_family_home_reference_zones(ref):
    assert len(ref.devices) == 20 and len(ref.rooms) == 7
    z = zones(analyze(ref))
    assert z["C"] == ["nas", "laptop", "telefon"]
    assert z["S1"] == ["kamera_ogrod", "zamek", "glosnik"]
    assert z["S2"] == ["kamera_wejscie", "hub", "czujnik_drzwi", "czujnik_ogrod", "czujnik_sypialnia",
                       "lampa_salon", "lampa_kuchnia", "lampa_dziecko"]
    assert z["S3"] == ["niania", "tv", "pralka", "zarowka_ogrod", "zarowka_sypialnia", "zarowka_gabinet"]


def test_family_home_same_camera_class_vpn_vs_cloud(ref):
    an = analyze(ref)
    vpn, cloud = an.devices["kamera_wejscie"].assignment, an.devices["kamera_ogrod"].assignment
    assert (vpn.zone, vpn.rule) == ("S2", "R5") and (cloud.zone, cloud.rule) == ("S1", "R6")


def test_family_home_nas_flows(ref):
    an = analyze(ref)
    # F4: kamery (Z ≥ próg) w strefach bez słabych urządzeń dostają wyjątek do NAS.
    granted = {x.device: x.rule for x in an.exceptions if x.flow.type == "nas"}
    assert granted == {"kamera_wejscie": "F4", "kamera_ogrod": "F4"}
    # F2: słaba TV w S3 – odtwarzanie z NAS odrzucone, ceną jest utrata funkcji zamiast drogi do Rdzenia.
    assert [(x.device, x.flow.label, x.rule) for x in an.rejected] == [("tv", "odtwarzanie z NAS", "F2")]
    S = an.summary()
    assert (S["core_reach_flat"], S["core_reach"], S["rejected"]) == (6, 0, 1)
    assert any("„tv”" in r and "odrzucony" in r for r in an.recommendations)
    no_tv_nas = replace(ref, devices=tuple(replace(d, nas=False) if d.id == "tv" else d for d in ref.devices))
    assert analyze(no_tv_nas).summary()["rejected"] == 0


def test_family_home_sensitive_data_out(ref):
    an = analyze(ref)
    out = {x.device: x for x in an.data_out}
    assert set(out) == {"kamera_ogrod", "niania", "zamek", "tv", "glosnik"}
    assert out["niania"].categories == ("obraz", "dzwiek") and out["niania"].weak_channel
    assert out["zamek"].categories == ("dostep",) and not out["zamek"].weak_channel
    assert "kamera_wejscie" not in out          # VPN zamiast chmury – obraz nie opuszcza domu
    assert any("„niania”" in r and "dane wrażliwe" in r for r in an.recommendations)


def test_family_home_paths_reduced(ref):
    S = analyze(ref).summary()
    assert (S["pairs_flat"], S["pairs"]) == (40, 10)


# --- kawalerka: jedna sieć IoT ------------------------------------------------------------------------


def test_studio_one_network():
    scn = load("kawalerka.yaml")
    an = analyze(scn)
    assert an.zones == ("S3",) and {r.zone for r in an.iot()} == {"S3"}
    # Zamek dzieli strefę z tanią kamerą chmurową.
    assert "kamera_zwierzeta" in an.paths.attackers_of("zamek")
    # Sterowanie z Rdzenia (casting, mDNS) w kwarantannie wymaga wyjątków.
    assert {x.device for x in an.exceptions if x.flow.type == "cli"} == {"tv", "glosnik"}
    # Sama separacja Rdzenia: droga do Rdzenia znika, ścieżki między urządzeniami IoT zostają.
    S = an.summary()
    assert S["core_reach"] == 0 < S["core_reach_flat"] and S["pairs"] == S["pairs_flat"]
    # Router z 2 i 3 sieciami IoT skraca listę ścieżek.
    pairs = [analyze(scn.with_settings(iot_networks=k)).summary()["pairs"] for k in (1, 2, 3)]
    assert pairs[0] > pairs[1] >= pairs[2]


# --- mieszkanie_zigbee: hub i najsłabsze ogniwo -------------------------------------------------------


def test_zigbee_weak_sensor_pulls_hub_to_quarantine():
    scn = load("mieszkanie_zigbee.yaml")
    an = analyze(scn)
    hub = an.devices["hub"].assignment
    # R3: zmierzony czujnik nie ma aktualizacji (5.3-2, proweniencja tested) – blokada przechodzi na hub.
    assert (hub.zone, hub.rule, hub.weakest) == ("S3", "R3", "czujnik_kuchnia_stary") and "5.3-2" in hub.reason
    assert an.devices["hub"].Z >= scn.rubric.s1_gate.value       # sam hub spełnia próg
    assert not an.devices["hub"].blocked                         # i wymagania obowiązkowe
    zigbee = [r for r in an.devices.values() if r.zigbee]
    assert len(zigbee) == 10 and all(r.zone == "S3" for r in zigbee)
    # Aplikacja lokalna huba w kwarantannie wymaga wyjątku z Rdzenia.
    assert any(x.device == "hub" and x.flow.type == "cli" for x in an.exceptions)
    # Hub wysyła do chmury zdarzenia swoich czujników Zigbee – obecność domowników opuszcza dom.
    hub_out = next(x for x in an.data_out if x.device == "hub")
    assert "obecnosc" in hub_out.categories


def test_zigbee_without_weak_sensor_hub_goes_to_s1():
    scn = load("mieszkanie_zigbee.yaml")
    fixed = replace(scn, devices=tuple(replace(d, overrides={}) for d in scn.devices))
    assert analyze(fixed).devices["hub"].zone == "S1"
