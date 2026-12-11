from __future__ import annotations

import pytest

from engine.flows import ALLOWED, CONDITIONAL, EXCEPTION, REJECTED, FlowProfile, data_of, decide, exception_direction, in_policy, required_flows

from .helpers import ARCHETYPES, RUBRIC, archetype_variant, scenario


def _flows(archetype, extra=(), **kw):
    scn = scenario([{"id": "d", "archetype": archetype, "room": "sal", **kw}], extra_archetypes=extra)
    return [(f.type, f.label) for f in required_flows(scn, scn.device("d"))]


def test_cloud_only_device():
    assert _flows("cheap_cam") == [("cloud", "chmura producenta (funkcje podstawowe)")]


def test_hybrid_device_remote_modes():
    assert ("cloud", "zdalny dostęp przez chmurę producenta") in _flows("lock")
    vpn = _flows("lock", remote="vpn")
    assert ("cli", "dostęp zdalny przez VPN domowy (z Rdzenia)") in vpn
    assert all(t != "cloud" for t, _ in vpn)
    assert all(t not in ("cloud", "cli") or "lokal" in lab for t, lab in _flows("lock", remote="none"))


def test_local_and_nas_flows():
    f = _flows("local_cam", local=True, nas=True)
    assert ("cli", "sterowanie i podgląd lokalny") in f
    assert ("nas", "zapis nagrań na NAS") in f
    assert ("nas", "odtwarzanie z NAS") in _flows("tv", nas=True)


def test_zigbee_and_core():
    assert _flows("zb_bulb") == [("radio", "sieć Zigbee do huba")]
    assert _flows("nas") == []


def test_update_flow_only_for_auto_updates():
    assert ("upd", "pobieranie aktualizacji") in _flows("lock")
    assert all(t != "upd" for t, _ in _flows("tv"))                       # manual
    assert ("upd", "pobieranie aktualizacji") in _flows("tv", overrides={"upd": "auto"})


def test_unknown_update_uses_worst_value():
    # Archetyp deklaruje auto, ale pochodzenie nieznane: punktacja liczy „brak”, przepływ też nie powstaje.
    shady = archetype_variant("lock", "shady_lock", upd=("auto", "unknown"))
    assert all(t != "upd" for t, _ in _flows("shady_lock", extra=[shady]))


def test_policy_of_zones():
    z = RUBRIC.zones
    scn = scenario([{"id": "d", "archetype": "tv", "room": "sal", "nas": True}])
    flows = {f.type: f for f in required_flows(scn, scn.device("d"))}
    assert in_policy(flows["cloud"], z["S1"])
    assert not in_policy(flows["cloud"], z["S2"])       # S2 bez internetu
    assert in_policy(flows["cli"], z["S2"])
    assert not in_policy(flows["cli"], z["S3"])         # brak ruchu z Rdzenia do kwarantanny
    assert not any(in_policy(flows["nas"], z[k]) for k in ("S1", "S2", "S3"))  # IoT → Rdzeń nigdy w polityce
    assert exception_direction(flows["cli"], "S3") == "Rdzeń → S3"
    assert exception_direction(flows["nas"], "S2") == "S2 → NAS (Rdzeń)"
    assert exception_direction(flows["cloud"], "S2") == "S2 → internet"


def _flow(archetype, kind, **kw):
    scn = scenario([{"id": "d", "archetype": archetype, "room": "sal", **kw}])
    return next(f for f in required_flows(scn, scn.device("d")) if f.type == kind)


def test_flow_rules():
    z = RUBRIC.zones
    radio = _flow("zb_bulb", "radio")
    cloud = _flow("tv", "cloud")
    cli = _flow("tv", "cli")
    nas = _flow("tv", "nas", nas=True)
    cam = _flow("cheap_cam", "cloud")

    def rule(flow, zone, **kw):
        kw = {"weak": False, "weak_neighbours": [], **kw}
        x = decide(flow, zone, z[zone], **kw)
        return x.rule, x.status

    assert decide(radio, "S2", None, weak=True, weak_neighbours=[]).rule == "F1"
    assert rule(nas, "S3", weak=True) == ("F2", REJECTED)
    nb = decide(nas, "S1", z["S1"], weak=False, weak_neighbours=["zarowka"])
    assert (nb.rule, nb.status) == ("F3", REJECTED) and "zarowka" in nb.reason
    assert rule(nas, "S1") == ("F4", EXCEPTION)
    assert rule(cam, "S3", sensitive=("obraz z kamery",), weak_enc="brak") == ("F5", CONDITIONAL)
    assert rule(cam, "S3", sensitive=("obraz z kamery",)) == ("F6", ALLOWED)     # kanał bez zastrzeżeń
    assert rule(cam, "S3", weak_enc="brak") == ("F6", ALLOWED)                   # brak danych wrażliwych
    assert rule(cloud, "S1") == ("F6", ALLOWED)
    assert rule(cli, "S3", weak=True) == ("F7", EXCEPTION)        # ruch z Rdzenia do kwarantanny
    assert rule(cloud, "S2") == ("F7", EXCEPTION)                 # chmura w strefie bez internetu


@pytest.mark.parametrize(
    "archetype, remote, code",
    [("cheap_cam", "relay", "I"), ("cheap_cam", "none", "I"), ("lock", "relay", "I"), ("lock", "vpn", "L"),
     ("lock", "none", "–"), ("tv", "relay", "I·L")],
)
def test_flow_profile(archetype, remote, code):
    scn = scenario([{"id": "d", "archetype": archetype, "room": "sal", "remote": remote}])
    assert FlowProfile.of(required_flows(scn, scn.device("d"))).code == code


def test_data_categories_follow_capabilities():
    assert _flow("cheap_cam", "cloud").data == ("obraz", "dzwiek")
    assert _flow("lock", "cloud").data == ("dostep",)
    assert _flow("local_cam", "nas", nas=True).data == ("obraz",)
    assert _flow("tv", "nas", nas=True).data == ("multimedia",)
    assert _flow("lock", "upd").data == ()                # aktualizacje nie niosą danych domowników


def test_hub_carries_data_of_its_zigbee_devices():
    scn = scenario([
        {"id": "hub", "archetype": "hub", "room": "sal"},
        {"id": "czujnik", "archetype": "sensor", "room": "sal"},
    ])
    assert "obecnosc" in data_of(scn, scn.device("hub"))
    alone = scenario([{"id": "hub", "archetype": "hub", "room": "sal"}])
    assert "obecnosc" not in data_of(alone, alone.device("hub"))
