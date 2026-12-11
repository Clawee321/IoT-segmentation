"""Klasyfikacja (słabe, blokady), reguły przydziału R0–R7, najsłabsze ogniwo huba, mniejsza liczba sieci,
reguły przepływów do Rdzenia F2–F4 i ścieżki ataku (docs/model.md §2, §4–§6)."""

from __future__ import annotations

import pytest

from engine import analyze, load_scenario

from .conftest import SCENARIOS
from .helpers import RUBRIC, archetype_variant, scenario

CORE_HOME = [{"id": "telefon", "archetype": "pc", "room": "sal"}, {"id": "nas", "archetype": "nas", "room": "gab"}]


def _zones(devices, **kw) -> dict[str, tuple[str, str]]:
    an = analyze(scenario(CORE_HOME + devices, **kw))
    return {i: (r.zone, r.assignment.rule) for i, r in an.devices.items()}


def test_r0_core_resources_stay_in_core():
    z = _zones([])
    assert z == {"telefon": ("C", "R0"), "nas": ("C", "R0")}


@pytest.mark.parametrize(
    "device, zone, rule",
    [
        ({"archetype": "lock", "remote": "vpn"}, "S2", "R5"),      # Z = 9,1, brak przepływu do chmury
        ({"archetype": "lock", "remote": "none"}, "S2", "R5"),
        ({"archetype": "lock", "remote": "relay"}, "S1", "R6"),    # przepływ do chmury, Z ≥ 6
        ({"archetype": "speaker"}, "S1", "R6"),                    # cloud: only, Z = 8
        ({"archetype": "tv"}, "S3", "R4"),                         # Z = 5,35 < 6, bez blokady
        ({"archetype": "cheap_cam", "remote": "none"}, "S3", "R3"),  # blokada: hasło uniwersalne, brak aktualizacji…
        ({"archetype": "cheap_bulb"}, "S3", "R3"),                 # blokada: brak aktualizacji (5.3-2)
    ],
)
def test_rules_r3_to_r6(device, zone, rule):
    assert _zones([{"id": "d", "room": "sal", **device}])["d"] == (zone, rule)


def test_rule_codes_match_rubric_and_flow_rules():
    from engine.flows import FLOW_RULES
    from engine.rules import RULES
    assert list(RULES) == [f"R{i}" for i in range(8)]
    assert list(FLOW_RULES) == [f"F{i}" for i in range(1, 8)]


def test_r3_blocking_beats_high_score():
    # Urządzenie z wysokim Z, ale z uniwersalnym hasłem (5.1-1, M): średnia nie ukrywa wymagania obowiązkowego.
    lock = archetype_variant("lock", "lock_universal", cred=("universal", "tested"))
    an = analyze(scenario(CORE_HOME + [{"id": "d", "archetype": "lock_universal", "room": "sal"}],
                          extra_archetypes=[lock]))
    r = an.devices["d"]
    assert r.Z >= RUBRIC.s1_gate.value and r.weak
    assert (r.zone, r.assignment.rule) == ("S3", "R3") and "5.1-1" in r.assignment.reason
    assert [v.provision for v in r.blocked] == ["5.1-1"]


def test_r3_unknown_value_counts_as_violation():
    # „unknown” → najgorsza wartość skali, a ta narusza 5.5-1: blokada także bez pewności.
    lock = archetype_variant("lock", "lock_unknown_enc", enc=("tls", "unknown"))
    an = analyze(scenario([{"id": "d", "archetype": "lock_unknown_enc", "room": "sal"}], extra_archetypes=[lock]))
    assert an.devices["d"].assignment.rule == "R3"
    assert [v.provision for v in an.devices["d"].blocked] == ["5.5-1"]


def test_weak_devices_are_isolated_before_internet_need():
    # Słabe urządzenie bez potrzeby chmury i tak trafia do S3 – izolacja słabych ma pierwszeństwo (R4 przed R5).
    weak_lock = archetype_variant("lock", "weak_lock", cred=("unique", "tested"), upd=("manual", "tested"),
                                  surf=("many", "tested"), res=("none", "tested"))
    z = _zones([{"id": "d", "archetype": "weak_lock", "room": "sal", "remote": "none"}], extra_archetypes=[weak_lock])
    assert z["d"] == ("S3", "R4")


def test_weak_devices_only_in_quarantine():
    for name in ("dom_rodzinny.yaml", "kawalerka.yaml", "mieszkanie_zigbee.yaml"):
        an = analyze(load_scenario(SCENARIOS / name))
        assert all(r.zone == "S3" for r in an.iot() if r.weak and not r.zigbee), name


def test_r1_zigbee_inherits_hub_zone():
    z = _zones([
        {"id": "hub", "archetype": "hub", "room": "sal", "remote": "none"},
        {"id": "lampa", "archetype": "zb_bulb", "room": "sal"},
    ])
    assert z["hub"] == ("S2", "R5") and z["lampa"] == ("S2", "R1")


def test_r2_zigbee_without_hub_is_isolated():
    an = analyze(scenario([{"id": "lampa", "archetype": "zb_bulb", "room": "sal"}]))
    assert (an.devices["lampa"].zone, an.devices["lampa"].assignment.rule) == ("X", "R2")
    assert an.paths.pairs == () and an.flat_paths.pairs == ()


def test_hub_uses_weakest_link():
    hub = {"id": "hub", "archetype": "hub", "room": "sal", "remote": "relay"}
    good = {"id": "czujnik", "archetype": "sensor", "room": "sal"}
    weak = {"id": "slaby", "archetype": "sensor", "room": "sal", "overrides": {"surf": "many", "res": "none"}}
    blocked = {"id": "stary", "archetype": "sensor", "room": "sal", "overrides": {"upd": "none"}}
    assert _zones([hub, good])["hub"] == ("S1", "R6")
    # R4: słaby czujnik (Z < próg) obniża Z huba.
    an = analyze(scenario(CORE_HOME + [hub, good, weak]))
    a = an.devices["hub"].assignment
    assert (a.zone, a.rule, a.weakest) == ("S3", "R4", "slaby")
    assert a.z_used == pytest.approx(an.devices["slaby"].Z)
    assert a.z_used < an.devices["hub"].Z
    assert an.devices["czujnik"].zone == "S3"     # cała sieć Zigbee idzie za hubem
    # R3: blokada czujnika (brak aktualizacji, 5.3-2) przechodzi na hub, choć sam hub ją spełnia.
    an = analyze(scenario(CORE_HOME + [hub, good, blocked]))
    a = an.devices["hub"].assignment
    assert (a.zone, a.rule, a.weakest) == ("S3", "R3", "stary") and "5.3-2" in a.reason
    assert not an.devices["hub"].blocked and not an.devices["hub"].weak   # hub sam nie jest punktem wejścia


@pytest.mark.parametrize(
    "networks, expected",
    [
        (3, {"vpn_lock": ("S2", "R5"), "cloud_lock": ("S1", "R6"), "tv": ("S3", "R4")}),
        (2, {"vpn_lock": ("S1", "R7"), "cloud_lock": ("S1", "R6"), "tv": ("S3", "R4")}),   # brak S2 → S1
        (1, {"vpn_lock": ("S3", "R7"), "cloud_lock": ("S3", "R7"), "tv": ("S3", "R4")}),   # tylko S3
    ],
)
def test_r7_fallback_when_zone_unavailable(networks, expected):
    devices = [
        {"id": "vpn_lock", "archetype": "lock", "room": "sal", "remote": "vpn"},
        {"id": "cloud_lock", "archetype": "lock", "room": "sal"},
        {"id": "tv", "archetype": "tv", "room": "sal"},
    ]
    an = analyze(scenario(CORE_HOME + devices, networks=networks))
    assert {i: (an.devices[i].zone, an.devices[i].assignment.rule) for i in expected} == expected
    assert an.devices["vpn_lock"].assignment.intended == (None if networks == 3 else "S2")


def test_r7_recommends_extra_network_for_exposed_target():
    an = analyze(scenario(CORE_HOME + [
        {"id": "zamek", "archetype": "lock", "room": "sal"},
        {"id": "zarowka", "archetype": "cheap_bulb", "room": "sal"},
    ], networks=1))
    assert an.devices["zamek"].assignment.rule == "R7"
    assert any("zamek" in r and "Dodatkowa sieć IoT" in r for r in an.recommendations)


def test_near_gate_flag():
    an = analyze(scenario([
        {"id": "tv", "archetype": "tv", "room": "sal"},            # Z = 5,35: |5,35 − 6| > 0,5
        {"id": "pralka", "archetype": "appliance", "room": "sal"},  # Z = 5,45: |5,45 − 6| > 0,5
        {"id": "tv2", "archetype": "tv", "room": "sal", "overrides": {"res": "full"}},  # Z = 5,85
    ]))
    assert not an.devices["tv"].assignment.near_gate
    assert an.devices["tv2"].assignment.near_gate


def test_every_iot_device_has_reason():
    an = analyze(scenario(CORE_HOME + [
        {"id": "hub", "archetype": "hub", "room": "sal"}, {"id": "lampa", "archetype": "zb_bulb", "room": "sal"},
        {"id": "tv", "archetype": "tv", "room": "sal"}, {"id": "zamek", "archetype": "lock", "room": "sal"},
    ]))
    assert all(r.assignment.reason for r in an.devices.values())


# --- ścieżki ataku ----------------------------------------------------------


def test_attack_paths_flat_vs_segmented():
    an = analyze(scenario(CORE_HOME + [
        {"id": "zarowka", "archetype": "cheap_bulb", "room": "sal"},   # słaba, S3
        {"id": "zamek", "archetype": "lock", "room": "sal"},           # cenny cel, S1
        {"id": "niania", "archetype": "cheap_cam", "room": "sal"},     # słaba i cenna, S3
    ]))
    assert set(an.flat_paths.pairs) == {("zarowka", "zamek"), ("zarowka", "niania"), ("niania", "zamek")}
    assert an.paths.pairs == (("zarowka", "niania"),)
    assert set(an.flat_paths.core_reach) == {"zarowka", "niania"} and an.paths.core_reach == ()


def test_weak_device_flow_to_core_is_rejected():
    devices = CORE_HOME + [
        {"id": "tv", "archetype": "tv", "room": "sal", "nas": True},
        {"id": "zarowka", "archetype": "cheap_bulb", "room": "sal"},
    ]
    an = analyze(scenario(devices))
    assert an.devices["tv"].zone == an.devices["zarowka"].zone == "S3"
    # F2: TV jest słaba – przepływ do NAS odrzucony, więc strefa nie ma drogi do Rdzenia.
    assert [(x.device, x.rule) for x in an.rejected] == [("tv", "F2")]
    assert an.paths.core_reach == () and set(an.flat_paths.core_reach) == {"tv", "zarowka"}
    assert any("„tv”" in r and "odrzucony" in r for r in an.recommendations)
    devices[2] = {**devices[2], "nas": False}
    an = analyze(scenario(devices))
    assert an.rejected == [] and not any("„tv”" in r for r in an.recommendations)


def test_flow_to_core_needs_zone_without_weak_devices():
    cam = {"id": "kamera", "archetype": "local_cam", "room": "sal", "remote": "relay", "nas": True}
    bulb = {"id": "zarowka", "archetype": "cheap_bulb", "room": "sal"}
    # 3 sieci: kamera (Z ≥ próg) w S1, żarówka w S3 – F4 przyznaje wyjątek do NAS.
    an = analyze(scenario(CORE_HOME + [cam, bulb]))
    assert not an.devices["kamera"].weak and an.devices["kamera"].zone == "S1"
    assert [(x.device, x.rule) for x in an.exceptions if x.flow.type == "nas"] == [("kamera", "F4")]
    # 1 sieć: wspólna strefa ze słabą żarówką – F3 odrzuca, rekomendacja wskazuje sąsiada.
    an = analyze(scenario(CORE_HOME + [cam, bulb], networks=1))
    assert [(x.device, x.rule) for x in an.rejected] == [("kamera", "F3")]
    assert "zarowka" in an.rejected[0].reason
    assert any("przenieś" in r and "zarowka" in r for r in an.recommendations)


@pytest.mark.parametrize("name", ["dom_rodzinny.yaml", "kawalerka.yaml", "mieszkanie_zigbee.yaml"])
@pytest.mark.parametrize("networks", [1, 2, 3])
def test_no_core_reach_after_segmentation(name, networks):
    an = analyze(load_scenario(SCENARIOS / name).with_settings(iot_networks=networks))
    assert an.paths.core_reach == ()
    granted = {x.device for x in an.exceptions if x.flow.type == "nas"}
    assert all(not an.devices[i].weak for i in granted)


def test_segmentation_never_adds_paths(ref):
    for networks in (1, 2, 3):
        an = analyze(ref.with_settings(iot_networks=networks))
        assert set(an.paths.pairs) <= set(an.flat_paths.pairs)
        assert set(an.paths.core_reach) <= set(an.flat_paths.core_reach)


def test_deterministic(ref):
    a, b = analyze(ref), analyze(ref)
    assert {i: r.assignment for i, r in a.devices.items()} == {i: r.assignment for i, r in b.devices.items()}
    assert a.paths == b.paths
