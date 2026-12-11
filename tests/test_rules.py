"""Reguły przydziału R0–R4, najsłabsze ogniwo huba, mniejsza liczba sieci i ścieżki ataku (docs/model.md §3–§5)."""

from __future__ import annotations

import pytest

from engine import analyze

from .helpers import archetype_variant, scenario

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
        ({"archetype": "lock", "remote": "vpn"}, "S2", "R2"),      # nie potrzebuje chmury
        ({"archetype": "lock", "remote": "none"}, "S2", "R2"),
        ({"archetype": "lock", "remote": "relay"}, "S1", "R3"),    # chmura, Z = 9,1 ≥ 6
        ({"archetype": "speaker"}, "S1", "R3"),                    # cloud: only, Z = 8
        ({"archetype": "tv"}, "S3", "R4"),                         # cloud: only, Z = 5,35 < 6
        ({"archetype": "cheap_cam", "remote": "none"}, "S3", "R4"),  # cloud: only – remote nie zmienia potrzeby chmury
    ],
)
def test_rules_r2_r3_r4(device, zone, rule):
    assert _zones([{"id": "d", "room": "sal", **device}])["d"] == (zone, rule)


def test_r2_is_checked_before_trust():
    # Słabe urządzenie bez potrzeby chmury trafia do S2 (bez internetu), nie do kwarantanny.
    weak_lock = archetype_variant("lock", "weak_lock", cred=("universal", "tested"), upd=("none", "tested"))
    z = _zones([{"id": "d", "archetype": "weak_lock", "room": "sal", "remote": "none"}], extra_archetypes=[weak_lock])
    assert z["d"] == ("S2", "R2")


def test_r1_zigbee_inherits_hub_zone():
    z = _zones([
        {"id": "hub", "archetype": "hub", "room": "sal", "remote": "none"},
        {"id": "lampa", "archetype": "zb_bulb", "room": "sal"},
    ])
    assert z["hub"] == ("S2", "R2") and z["lampa"] == ("S2", "R1")


def test_zigbee_without_hub_is_isolated():
    an = analyze(scenario([{"id": "lampa", "archetype": "zb_bulb", "room": "sal"}]))
    assert an.devices["lampa"].zone == "X"
    assert an.paths.pairs == () and an.flat_paths.pairs == ()


def test_hub_uses_weakest_link():
    hub = {"id": "hub", "archetype": "hub", "room": "sal", "remote": "relay"}
    good = {"id": "czujnik", "archetype": "sensor", "room": "sal"}
    weak = {"id": "stary", "archetype": "sensor", "room": "sal", "overrides": {"upd": "none", "vuln": "absent"}}
    assert _zones([hub, good])["hub"] == ("S1", "R3")
    an = analyze(scenario(CORE_HOME + [hub, good, weak]))
    a = an.devices["hub"].assignment
    assert (a.zone, a.rule, a.weakest) == ("S3", "R4", "stary")
    assert a.z_used == pytest.approx(an.devices["stary"].Z)
    assert a.z_used < an.devices["hub"].Z
    assert an.devices["czujnik"].zone == "S3"     # cała sieć Zigbee idzie za hubem


@pytest.mark.parametrize(
    "networks, expected",
    [
        (3, {"vpn_lock": "S2", "cloud_lock": "S1", "tv": "S3"}),
        (2, {"vpn_lock": "S1", "cloud_lock": "S1", "tv": "S3"}),   # brak S2: Z ≥ próg → S1
        (1, {"vpn_lock": "S3", "cloud_lock": "S3", "tv": "S3"}),   # tylko S3
    ],
)
def test_fallback_when_zone_unavailable(networks, expected):
    devices = [
        {"id": "vpn_lock", "archetype": "lock", "room": "sal", "remote": "vpn"},
        {"id": "cloud_lock", "archetype": "lock", "room": "sal"},
        {"id": "tv", "archetype": "tv", "room": "sal"},
    ]
    an = analyze(scenario(CORE_HOME + devices, networks=networks))
    assert {i: an.devices[i].zone for i in expected} == expected
    assert an.devices["vpn_lock"].assignment.fallback is (networks < 3)


def test_weak_local_device_falls_back_to_quarantine_without_s2():
    weak_lock = archetype_variant("lock", "weak_lock", cred=("universal", "tested"), upd=("none", "tested"))
    an = analyze(scenario([{"id": "d", "archetype": "weak_lock", "room": "sal", "remote": "none"}],
                          extra_archetypes=[weak_lock], networks=2))
    assert an.devices["d"].zone == "S3" and "niedostępna" in an.devices["d"].assignment.reason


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


def test_nas_exception_opens_core_to_whole_zone():
    devices = CORE_HOME + [
        {"id": "tv", "archetype": "tv", "room": "sal", "nas": True},
        {"id": "zarowka", "archetype": "cheap_bulb", "room": "sal"},
    ]
    an = analyze(scenario(devices))
    assert an.devices["tv"].zone == an.devices["zarowka"].zone == "S3"
    assert an.paths.core_reach == ("tv", "zarowka")
    assert len(an.recommendations) == 1 and "tv" in an.recommendations[0]
    devices[2] = {**devices[2], "nas": False}
    an = analyze(scenario(devices))
    assert an.paths.core_reach == () and an.recommendations == []


def test_segmentation_never_adds_paths(ref):
    for networks in (1, 2, 3):
        an = analyze(ref.with_settings(iot_networks=networks))
        assert set(an.paths.pairs) <= set(an.flat_paths.pairs)
        assert set(an.paths.core_reach) <= set(an.flat_paths.core_reach)


def test_deterministic(ref):
    a, b = analyze(ref), analyze(ref)
    assert {i: r.assignment for i, r in a.devices.items()} == {i: r.assignment for i, r in b.devices.items()}
    assert a.paths == b.paths
