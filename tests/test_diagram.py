"""Testy schematu sieci (app/diagram.py) – tekstu DOT rysowanego przez frontend (Graphviz w przeglądarce).

Schemat nie ma własnej logiki modelu – testy pilnują, żeby był wiernym obrazem wyniku silnika: każde urządzenie,
każda strefa, każdy przepływ (status = decyzja silnika) i każda ścieżka ataku; identyfikatory węzłów, po których
frontend rozpoznaje kliknięcia.
"""

from __future__ import annotations

import re

import pytest

from app.diagram import FLOW_STYLES, FLOW_TYPES, ZONE_COLORS, DiagramOptions, network_dot, palette
from engine import analyze, load_scenario
from engine.flows import RADIO, REJECTED

from .conftest import REFERENCE, SCENARIOS

NAMES = sorted(p.stem for p in SCENARIOS.glob("*.yaml"))
ALL_TYPES = frozenset(FLOW_TYPES)
STATUS_ORDER = (REJECTED, "warunkowy", "wyjątek", "dozwolony", RADIO)


@pytest.fixture(scope="module", params=NAMES)
def an(request):
    return analyze(load_scenario(SCENARIOS / f"{request.param}.yaml"))


@pytest.fixture(scope="module")
def ref_an():
    return analyze(load_scenario(SCENARIOS / f"{REFERENCE}.yaml"))


def expected_flows(an, focus=None) -> dict[str, int]:
    """Przepływy narysowane na schemacie: jeden na urządzenie i typ (bez radia), status = najgorszy z decyzji."""
    out: dict[str, int] = {}
    for r in an.devices.values():
        if r.core or (focus and r.id != focus):
            continue
        by_type: dict[str, list[str]] = {}
        for x in r.decisions:
            if x.flow.type != "radio":
                by_type.setdefault(x.flow.type, []).append(x.status)
        for statuses in by_type.values():
            st = min(statuses, key=STATUS_ORDER.index)
            out[st] = out.get(st, 0) + 1
    return out


# ---------------------------------------------------------------------------
# Schemat sieci
# ---------------------------------------------------------------------------


def test_diagram_has_every_device_and_zone(an):
    dot = network_dot(an).dot
    assert dot.count("{") == dot.count("}")
    for i in an.devices:
        assert f'"d_{i}" [id="dev-{i}", label=' in dot, i
    for z in ("C", *an.zones):
        assert f'subgraph "cluster_{z}"' in dot, z
    if an.members("X"):
        assert 'subgraph "cluster_X"' in dot


def test_diagram_flows_match_engine(an):
    d = network_dot(an, DiagramOptions(flow_types=ALL_TYPES))
    assert d.flows == expected_flows(an)


def test_diagram_attack_paths_match_engine(an):
    d = network_dot(an)
    assert d.attacks == len(an.paths.pairs) + len(an.paths.core_reach)
    flat = network_dot(an, DiagramOptions(flat=True))
    assert flat.attacks == len(an.flat_paths.pairs) + len(an.flat_paths.core_reach)
    assert flat.flows == {}                     # płaska sieć: bez decyzji przepływów segmentacji
    assert network_dot(an, DiagramOptions(attacks=False)).attacks == 0


def test_diagram_focus_on_device(ref_an):
    for i, r in ref_an.devices.items():
        d = network_dot(ref_an, DiagramOptions(flow_types=ALL_TYPES, focus=i))
        assert d.flows == expected_flows(ref_an, focus=i), i
        assert d.attacks == (sum(1 for a, t in ref_an.paths.pairs if i in (a, t))
                             + (i in ref_an.paths.core_reach))


def test_diagram_reference_core_protection(ref_an):
    """Scenariusz referencyjny: odtwarzanie TV z NAS odrzucone (F2), zapis kamery przy wejściu – wyjątek (F4)."""
    tv = network_dot(ref_an, DiagramOptions(flow_types=frozenset({"nas"}), focus="tv")).dot
    assert re.search(r'"d_tv" -> "d_nas" \[[^\]]*arrowhead="tee"', tv)
    assert "F2 odrzucony" in tv
    cam = network_dot(ref_an, DiagramOptions(flow_types=frozenset({"nas"}), focus="kamera_wejscie")).dot
    assert re.search(r'"d_kamera_wejscie" -> "d_nas" \[[^\]]*xlabel="F4 wyjątek"', cam)


def test_diagram_zone_uplinks_aggregate_internet_flows(ref_an):
    dot = network_dot(ref_an, DiagramOptions(flow_types=frozenset({"cloud"}))).dot
    for z in ref_an.zones:
        n = sum(1 for r in ref_an.members(z) if any(x.flow.type == "cloud" for x in r.decisions))
        if n:
            assert re.search(rf'internet -> "d_[^"]+" \[[^\]]*lhead="cluster_{z}"[^\]]*label="chmura ×{n}', dot), z


def test_diagram_deterministic(ref_an):
    assert network_dot(ref_an).dot == network_dot(ref_an).dot


def test_diagram_ids_for_frontend(an):
    """Frontend rozpoznaje kliknięcie urządzenia po id węzła „dev-<id>”, a ramkę strefy po „zone-<kod>”."""
    dot = network_dot(an).dot
    for i in an.devices:
        assert re.search(rf'"d_{re.escape(i)}" \[id="dev-{re.escape(i)}"', dot), i
    for z in ("C", *an.zones):
        assert f'id="zone-{z}"' in dot, z


def test_palette_covers_zones_and_statuses():
    p = palette()
    assert set(p["zones"]) == set(ZONE_COLORS)
    assert set(p["flows"]) == set(FLOW_STYLES)
    assert all(v["label"] for v in p["flows"].values())
    assert p["flow_types"] == FLOW_TYPES
