from __future__ import annotations

from engine import ModelOptions
from engine.flows import exception_direction, is_exception, required_flows

from .helpers import RUBRIC, archetype_variant, scenario


def _flows(archetype, extra=(), options=None, **kw):
    scn = scenario([{"id": "d", "archetype": archetype, "room": "sal", **kw}], extra_archetypes=extra)
    if options:
        scn = scn.with_options(options)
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


def test_p1_unknown_update_uses_worst_value():
    # Archetyp deklaruje auto, ale pochodzenie nieznane: punktacja liczy „brak”, przepływ też nie powstaje.
    shady = archetype_variant("lock", "shady_lock", upd=("auto", "unknown"))
    assert all(t != "upd" for t, _ in _flows("shady_lock", extra=[shady]))
    # Tryb zgodności z prototypem: przepływ z wartości deklarowanej.
    proto = _flows("shady_lock", extra=[shady], options=ModelOptions.prototype())
    assert ("upd", "pobieranie aktualizacji") in proto


def test_exceptions_follow_zone_policy():
    z = RUBRIC.zones
    scn = scenario([{"id": "d", "archetype": "tv", "room": "sal", "nas": True}])
    flows = {f.type: f for f in required_flows(scn, scn.device("d"))}
    assert not is_exception(flows["cloud"], z["S1"])
    assert is_exception(flows["cloud"], z["S2"])        # S2 bez internetu
    assert not is_exception(flows["cli"], z["S2"])
    assert is_exception(flows["cli"], z["S3"])          # brak ruchu z Rdzenia do kwarantanny
    assert all(is_exception(flows["nas"], z[k]) for k in ("S1", "S2", "S3"))  # IoT → Rdzeń zawsze wyjątek
    assert exception_direction(flows["cli"], "S3") == "Rdzeń → S3"
    assert exception_direction(flows["nas"], "S2") == "S2 → NAS (Rdzeń)"
    assert exception_direction(flows["cloud"], "S2") == "S2 → internet"
