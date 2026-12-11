"""Scenariusze wbudowane: każdy profilowany pod jeden problem (docs/model.md §7).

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
    assert (vpn.zone, vpn.rule) == ("S2", "R2") and (cloud.zone, cloud.rule) == ("S1", "R3")


def test_family_home_nas_exception_opens_core(ref):
    an = analyze(ref)
    nas_users = {x.device for x in an.exceptions if x.flow.type == "nas"}
    assert nas_users == {"kamera_wejscie", "kamera_ogrod", "tv"}
    # TV w S3 z wyjątkiem do NAS: wszystkie słabe urządzenia S3 mają drogę do Rdzenia – jak w płaskiej sieci.
    assert an.summary()["core_reach"] == an.summary()["core_reach_flat"] == 6
    assert len(an.recommendations) == 1 and "„tv”" in an.recommendations[0]
    # Zmiana konfiguracji (nie przydziału) usuwa drogę do Rdzenia.
    no_tv_nas = replace(ref, devices=tuple(replace(d, nas=False) if d.id == "tv" else d for d in ref.devices))
    assert analyze(no_tv_nas).summary()["core_reach"] == 0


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
    assert (hub.zone, hub.rule, hub.weakest) == ("S3", "R4", "czujnik_kuchnia_stary")
    assert an.devices["hub"].Z >= scn.rubric.s1_gate.value       # sam hub spełnia próg
    zigbee = [r for r in an.devices.values() if r.zigbee]
    assert len(zigbee) == 10 and all(r.zone == "S3" for r in zigbee)
    # Aplikacja lokalna huba w kwarantannie wymaga wyjątku z Rdzenia.
    assert any(x.device == "hub" and x.flow.type == "cli" for x in an.exceptions)


def test_zigbee_without_weak_sensor_hub_goes_to_s1():
    scn = load("mieszkanie_zigbee.yaml")
    fixed = replace(scn, devices=tuple(replace(d, overrides={}) for d in scn.devices))
    assert analyze(fixed).devices["hub"].zone == "S1"
