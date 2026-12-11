from __future__ import annotations

import itertools

import pytest

from engine.evaluate import evaluate, prepare
from engine.graph import ReachGraph

from .helpers import scenario


def test_segments_links_and_sinks():
    g = ReachGraph(nodes=["a", "b", "c", "z", "hub", "nas"], sinks={"nas"})
    g.segments = [("S1", ["a", "hub"]), ("S2", ["b"]), ("S3", ["c"])]
    g.links = [("z", "hub", "Zigbee")]
    g.sink_edges = [("b", "nas", "wyjątek do NAS")]
    r = g.reach()
    assert r["a"] == {"hub", "z"}
    assert r["z"] == {"a", "hub"}                 # Zigbee osiąga strefę przez hub
    assert r["b"] == {"nas"}
    assert r["c"] == frozenset()
    assert "nas" not in r                         # ujście nie jest źródłem ataku


def test_sinks_do_not_propagate():
    # Dwa segmenty z wyjątkiem do tego samego NAS nie łączą się przez NAS.
    g = ReachGraph(nodes=["a", "b", "nas"], sinks={"nas"})
    g.segments = [("S1", ["a"]), ("S2", ["b"])]
    g.sink_edges = [("a", "nas", "x"), ("b", "nas", "x")]
    r = g.reach()
    assert r["a"] == {"nas"} and r["b"] == {"nas"}


def test_sink_in_flat_segment_is_reachable_but_does_not_merge():
    g = ReachGraph(nodes=["a", "b", "nas"], sinks={"nas"})
    g.segments = [("F", ["a", "nas"]), ("S", ["b", "nas"])]
    r = g.reach()
    assert r["a"] == {"nas"} and r["b"] == {"nas"}
    assert g.sink_paths("a") == {"nas": "wspólna sieć F"}


def test_nas_exception_reaches_zone_mates(ref):
    # Wyjątek do NAS daje drogę do Rdzenia także sąsiadom w strefie (pesymistycznie: przez urządzenie z wyjątkiem).
    p = prepare(ref)
    asg = {i: "S3" for i in p.movable} | {"kamera_wejscie": "S1", "kamera_ogrod": "S1"}
    ev = evaluate(p, asg)
    assert ev.per["tv"].core_reach
    assert ev.per["pralka"].core_reach
    assert "nas" in ev.reach("pralka")
    assert ev.graph.sink_paths("pralka") == {"nas": "wyjątek do NAS (tv)"}
    asg["tv"] = "S2"
    ev = evaluate(p, asg)
    assert not ev.per["pralka"].core_reach and ev.per["tv"].core_reach


def test_impact_formula(ref):
    p = prepare(ref)
    asg = {i: "S3" for i in p.movable}
    ev = evaluate(p, asg)
    r = ev.per["kamera_wejscie"]
    reach = ev.reach("kamera_wejscie")
    k = sum(p.metrics[i].K for i in reach)
    assert r.n == len(reach)
    assert r.I == pytest.approx(min(3, k / 40 + 1))
    assert r.r == pytest.approx(p.metrics["kamera_wejscie"].R * p.metrics["kamera_wejscie"].E * (1 + r.I))


def test_component_aggregates_equal_explicit_closure(ref):
    # Szybka ścieżka (agregaty komponentów) = jawne domknięcie grafu, dla wszystkich przydziałów huba i kamer.
    p = prepare(ref)
    ids = ["hub", "tv", "kamera_ogrod", "zamek"]
    for combo in itertools.product(*(p.candidates[i] for i in ids)):
        asg = {i: "S3" for i in p.movable} | dict(zip(ids, combo))
        ev = evaluate(p, asg)
        for i, res in ev.per.items():
            reach = ev.reach(i)
            assert res.n == len(reach)
            assert res.core_reach == any(p.metrics[n].core for n in reach)


@pytest.mark.parametrize("name", ["dom_rodzinny.yaml", "dom_audyt.yaml"])
def test_fast_objective_equals_full_evaluation(name):
    # Szybka funkcja celu solvera = J z pełnej oceny na grafie, dla wszystkich przydziałów.
    from engine import load_scenario
    from engine.evaluate import objective

    from .conftest import SCENARIOS

    for lam in (0.0, 1.0):
        p = prepare(load_scenario(SCENARIOS / name).with_settings(lam=lam))
        for combo in itertools.product(*(p.candidates[i] for i in p.movable)):
            asg = dict(zip(p.movable, combo))
            assert objective(p, asg) == pytest.approx(evaluate(p, asg).J, abs=1e-9)


def test_fast_objective_without_hub():
    from engine.evaluate import objective

    scn = scenario([
        {"id": "lampa", "archetype": "zb_bulb", "room": "sal"},
        {"id": "tv", "archetype": "tv", "room": "sal", "nas": True},
        {"id": "pralka", "archetype": "appliance", "room": "sal"},
        {"id": "nas", "archetype": "nas", "room": "gab"},
    ])
    p = prepare(scn)
    for combo in itertools.product(*(p.candidates[i] for i in p.movable)):
        asg = dict(zip(p.movable, combo))
        assert objective(p, asg) == pytest.approx(evaluate(p, asg).J, abs=1e-9)


def test_p4_zigbee_without_hub_is_isolated_also_in_flat_network():
    scn = scenario([
        {"id": "lampa", "archetype": "zb_bulb", "room": "sal"},
        {"id": "tv", "archetype": "tv", "room": "sal"},
        {"id": "nas", "archetype": "nas", "room": "gab"},
    ])
    p = prepare(scn)
    seg = evaluate(p, {"tv": "S3"})
    flat = evaluate(p, {"tv": "S3"}, flat=True)
    m = p.metrics["lampa"]
    assert seg.zone_of["lampa"] == "X"
    assert seg.per["lampa"].r == pytest.approx(m.R * m.E)
    assert flat.per["lampa"].n == 0 and flat.per["lampa"].r == pytest.approx(m.R * m.E)
    assert flat.per["tv"].n == 1                       # tv osiąga tylko NAS, nie żarówkę bez huba
