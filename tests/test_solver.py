from __future__ import annotations

from dataclasses import replace

import pytest

from engine import ModelOptions, analyze, load_scenario
from engine.evaluate import prepare
from engine.results import verify
from engine.solver import Lcg, exhaustive, heuristic, solve

from .conftest import SCENARIOS
from .helpers import archetype_variant, scenario

EXACT = ["dom_rodzinny.yaml", "kawalerka.yaml", "mieszkanie_zigbee.yaml", "dom_audyt.yaml"]


def test_lcg_matches_park_miller():
    rnd = Lcg(7)
    assert rnd() == 7 * 16807 / 2147483647
    assert rnd() == (7 * 16807 * 16807 % 2147483647) / 2147483647


def test_deterministic(ref):
    a, b = solve(ref), solve(ref)
    assert a.assignment == b.assignment and a.evaluation.J == b.evaluation.J


@pytest.mark.parametrize("name", EXACT)
@pytest.mark.parametrize("lam", [0.5, 1.0, 3.0])
def test_default_solution_is_optimal(name, lam):
    scn = load_scenario(SCENARIOS / name).with_settings(lam=lam)
    an = analyze(scn, with_verification=True)
    assert not an.verification.skipped
    assert an.verification.is_optimal


def test_s1_gate(ref):
    p = prepare(ref)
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


def test_p5_exact_search_beats_heuristic_local_minimum():
    # Dom po audycie, λ = 0: heurystyka prototypu kończy w minimum lokalnym, pełne przeszukanie znajduje optimum.
    scn = load_scenario(SCENARIOS / "dom_audyt.yaml").with_settings(lam=0)
    proto = solve(scn.with_options(ModelOptions.prototype()))
    exact = solve(scn)
    assert proto.method == "heurystyka" and exact.method == "pełne przeszukanie"
    assert exact.evaluation.J < proto.evaluation.J - 1e-6
    x = exhaustive(prepare(scn), 10**6)
    assert exact.evaluation.J == pytest.approx(x.best_J)


def test_exact_search_respects_limit(ref):
    opts = replace(ref.rubric.model.options, exact_search_limit=100)
    sol = solve(ref.with_options(opts))
    assert sol.combinations > 100 and sol.method == "heurystyka"


def test_verify_skips_above_limit(ref):
    opts = replace(ref.rubric.model.options, verify_limit=10)
    scn = ref.with_options(opts)
    v = verify(scn, solve(scn))
    assert v.skipped and v.optimum_J is None and v.is_optimal is None


def test_heuristic_alone_close_to_optimum(ref):
    p = prepare(ref)
    _, hj = heuristic(p)
    x = exhaustive(p, 10**6)
    assert hj == pytest.approx(x.best_J)


def test_one_network_puts_all_iot_in_quarantine(ref):
    # Jedna sieć IoT: wszystkie urządzenia w S3. Wyjątki do NAS dają drogę do Rdzenia całej strefie,
    # więc ryzyko jest jak w płaskiej sieci (limit I = 3). Bez NAS (kawalerka) sama separacja Rdzenia już pomaga.
    an = analyze(ref.with_settings(iot_networks=1))
    assert set(an.assignment.values()) == {"S3"}
    assert an.kpis.risk == pytest.approx(an.kpis.flat_risk)
    assert an.kpis.core_reach == an.kpis.iot_devices
    flat_only = analyze(load_scenario(SCENARIOS / "kawalerka.yaml"))
    assert set(flat_only.assignment.values()) == {"S3"}
    assert flat_only.kpis.core_reach == 0 and flat_only.kpis.risk < flat_only.kpis.flat_risk


def test_device_configuration_changes_reduce_risk(ref):
    # Te same urządzenia, inna konfiguracja: niania z RTSP zamiast taniej kamery chmurowej, kamera w ogrodzie przez VPN.
    base = analyze(ref).kpis.risk
    nanny = tuple(replace(d, archetype="local_cam") if d.id == "niania" else d for d in ref.devices)
    assert analyze(replace(ref, devices=nanny)).kpis.risk < base
    vpn = tuple(replace(d, remote="vpn") if d.id == "kamera_ogrod" else d for d in ref.devices)
    assert analyze(replace(ref, devices=vpn)).kpis.risk < base


@pytest.mark.slow
def test_sensitivity_default_mode(ref):
    an = analyze(ref, with_sensitivity=True)
    assert set(an.sensitivity) == set(an.problem.movable)
    assert an.sensitivity["hub"] == "stabilna"
