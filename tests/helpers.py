"""Pomocnicze budowanie małych scenariuszy w testach."""

from __future__ import annotations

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
