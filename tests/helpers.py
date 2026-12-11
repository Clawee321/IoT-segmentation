"""Pomocnicze budowanie małych scenariuszy w testach."""

from __future__ import annotations

import random
from dataclasses import replace

from engine.schema import Attribute, Provenance, build_scenario, load_archetypes, load_rubric

RUBRIC = load_rubric()
ARCHETYPES = load_archetypes(None, RUBRIC)
ROOMS = {"sal": "Salon", "gab": "Gabinet"}


def archetype_variant(base: str, key: str, **attrs: tuple[str, str]):
    """Kopia archetypu z podmienionymi atrybutami: crit=(value, provenance)."""
    a = ARCHETYPES[base]
    new_attrs = dict(a.attributes)
    for crit, (value, prov) in attrs.items():
        new_attrs[crit] = Attribute(value, Provenance(prov))
    return replace(a, key=key, attributes=new_attrs)


def scenario(devices: list[dict], *, extra_archetypes=(), lam: float = 1.0, networks: int = 3, rubric=None):
    arch = dict(ARCHETYPES)
    for a in extra_archetypes:
        arch[a.key] = a
    raw = {"name": "test", "rooms": ROOMS, "settings": {"lambda": lam, "iot_networks": networks}, "devices": devices}
    return build_scenario(raw, rubric or RUBRIC, arch)


IP_IOT = ("cheap_cam", "local_cam", "cheap_bulb", "lock", "speaker", "tv", "appliance")
ZIGBEE = ("zb_bulb", "sensor")


def random_home_devices(seed: int, max_movable: int = 7) -> list[dict]:
    """Losowy (deterministyczny dla ziarna) mały dom: ≤ max_movable urządzeń IP IoT, opcjonalnie hub z Zigbee i NAS.

    Mała liczba urządzeń przenoszonych gwarantuje pełne przeszukanie, więc wynik solvera jest optimum –
    na tym opierają się testy własności modelu (tests/test_properties.py).
    """
    rnd = random.Random(seed)
    devices: list[dict] = [{"id": "telefon", "archetype": "pc", "room": "sal"}]
    has_nas = rnd.random() < 0.6
    if has_nas:
        devices.append({"id": "nas", "archetype": "nas", "room": "gab"})
    has_hub = rnd.random() < 0.7
    n_ip = rnd.randint(3, max_movable - (1 if has_hub else 0))
    if has_hub:
        devices.append({"id": "hub", "archetype": "hub", "room": "sal", "remote": rnd.choice(["relay", "vpn", "none"]),
                        "local": rnd.random() < 0.5})
        for k in range(rnd.randint(1, 3)):
            devices.append({"id": f"zb{k}", "archetype": rnd.choice(ZIGBEE), "room": rnd.choice(list(ROOMS))})
    for k in range(n_ip):
        key = rnd.choice(IP_IOT)
        a = ARCHETYPES[key]
        d: dict = {"id": f"d{k}_{key}", "archetype": key, "room": rnd.choice(list(ROOMS))}
        if a.cloud == "hybrid":
            d["remote"] = rnd.choice(["relay", "vpn", "none"])
        if a.local_control and rnd.random() < 0.5:
            d["local"] = True
        if a.nas_capable and has_nas and rnd.random() < 0.8:
            d["nas"] = True
        if rnd.random() < 0.3:
            crit = rnd.choice(list(RUBRIC.criteria))
            d["overrides"] = {crit: rnd.choice(list(RUBRIC.criteria[crit].levels))}
        devices.append(d)
    return devices


def random_home(seed: int, *, lam: float | None = None, networks: int = 3, max_movable: int = 7):
    rnd = random.Random(seed + 1000)
    lam = rnd.choice([0.0, 0.5, 1.0, 2.0]) if lam is None else lam
    return scenario(random_home_devices(seed, max_movable), lam=lam, networks=networks)
