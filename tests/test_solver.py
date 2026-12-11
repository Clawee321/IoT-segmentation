from __future__ import annotations

from dataclasses import replace

import pytest

from engine import ModelOptions, analyze, load_scenario
from engine.evaluate import prepare
from engine.results import verify
from engine.solver import Lcg, exhaustive, heuristic, solve

from .conftest import SCENARIOS
from .helpers import archetype_variant, scenario

VARIANTS = ["dom7.yaml", "dom7_kamera_vpn.yaml", "dom7_jedna_siec.yaml", "dom7_niania_rtsp.yaml"]


def test_lcg_matches_park_miller():
    rnd = Lcg(7)
    assert rnd() == 7 * 16807 / 2147483647
    assert rnd() == (7 * 16807 * 16807 % 2147483647) / 2147483647


def test_deterministic(dom7):
    a, b = solve(dom7), solve(dom7)
    assert a.assignment == b.assignment and a.evaluation.J == b.evaluation.J


@pytest.mark.parametrize("name", VARIANTS)
@pytest.mark.parametrize("lam", [0.5, 1.0, 3.0])
def test_default_solution_is_optimal(name, lam):
    scn = load_scenario(SCENARIOS / name).with_settings(lam=lam)
    an = analyze(scn, with_verification=True)
    assert not an.verification.skipped
    assert an.verification.is_optimal


def test_s1_gate(dom7):
    p = prepare(dom7)
    assert "S1" not in p.candidates["tv"]                # Z 5,35 < 6
    assert "S1" in p.candidates["zamek"]
    assert p.gate_blockers["tv"] == ("tv",)


def _weak_zigbee_home():
    weak = archetype_variant("zb_bulb", "weak_zb", cred=("universal", "assumed"), enc=("none", "unknown"),
                             surf=("many", "assumed"))
    devices = [
        {"id": "hub", "archetype": "hub", "room": "sal", "remote": "none", "local": True},
        {"id": "slaba_lampa", "archetype": "weak_zb", "room": "sal"},
        {"id": "zamek", "archetype": "lock", "room": "sal"},
        {"id": "telefon", "archetype": "pc", "room": "sal"},
    ]
    return scenario(devices, extra_archetypes=[weak])


def test_p2_weak_zigbee_blocks_hub_from_s1():
    scn = _weak_zigbee_home()
    p = prepare(scn)
    assert p.metrics["slaba_lampa"].Z < 6 <= p.metrics["hub"].Z
    assert "S1" not in p.candidates["hub"]
    assert p.gate_blockers["hub"] == ("slaba_lampa",)
    an = analyze(scn)
    assert an.evaluation.zone_of["slaba_lampa"] != "S1"
    assert an.explain("slaba_lampa")["s1_blocked_by"] == ["slaba_lampa"]
    # Prototyp: brama sprawdza tylko hub.
    assert "S1" in prepare(scn.with_options(ModelOptions.prototype())).candidates["hub"]


def test_p5_exact_search_beats_heuristic_local_minimum(dom7):
    scn = dom7.with_settings(lam=0)
    proto = solve(scn.with_options(ModelOptions.prototype()))
    exact = solve(scn)
    assert proto.method == "heurystyka" and exact.method == "pełne przeszukanie"
    assert exact.evaluation.J < proto.evaluation.J - 1e-6
    x = exhaustive(prepare(scn), 10**6)
    assert exact.evaluation.J == pytest.approx(x.best_J)


def test_exact_search_respects_limit(dom7):
    opts = replace(dom7.rubric.model.options, exact_search_limit=100)
    sol = solve(dom7.with_options(opts))
    assert sol.combinations > 100 and sol.method == "heurystyka"


def test_verify_skips_above_limit(dom7):
    opts = replace(dom7.rubric.model.options, verify_limit=10)
    scn = dom7.with_options(opts)
    v = verify(scn, solve(scn))
    assert v.skipped and v.optimum_J is None and v.is_optimal is None


def test_heuristic_alone_close_to_optimum(dom7):
    p = prepare(dom7)
    _, hj = heuristic(p)
    x = exhaustive(p, 10**6)
    assert hj == pytest.approx(x.best_J)


def test_one_network_gives_no_risk_reduction():
    # Pokaz 2: jedna sieć IoT – wszystkie urządzenia w S3, ryzyko jak w płaskiej sieci (limit I = 3).
    an = analyze(load_scenario(SCENARIOS / "dom7_jedna_siec.yaml"))
    assert set(an.assignment.values()) == {"S3"}
    assert an.kpis.risk == pytest.approx(an.kpis.flat_risk)


def test_demos_reduce_risk(dom7):
    base = analyze(dom7).kpis.risk
    assert analyze(load_scenario(SCENARIOS / "dom7_niania_rtsp.yaml")).kpis.risk < base
    assert analyze(load_scenario(SCENARIOS / "dom7_kamera_vpn.yaml")).kpis.risk < base


@pytest.mark.slow
def test_sensitivity_default_mode(dom7):
    an = analyze(dom7, with_sensitivity=True)
    assert set(an.sensitivity) == set(an.problem.movable)
    assert an.sensitivity["hub"] == "stabilna"
