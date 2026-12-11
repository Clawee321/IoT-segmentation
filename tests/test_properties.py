"""Ogólne własności modelu (etap 2): sprawdzane na losowych małych domach i na scenariuszach.

Losowe domy są deterministyczne (stałe ziarna) i na tyle małe, że solver używa pełnego przeszukania –
wynik jest optimum, więc własności wynikające ze wzorów muszą zachodzić dokładnie. Uzasadnienia: docs/model.md §9.
"""

from __future__ import annotations

from dataclasses import replace

import pytest

from engine import analyze, load_scenario
from engine.evaluate import TRUSTED_ZONE, prepare
from engine.experiments import parameters, summary
from engine.scoring import trust_score
from engine.solver import solve

from .conftest import SCENARIOS
from .helpers import ARCHETYPES, RUBRIC, random_home, random_home_devices, scenario

EXACT = "pełne przeszukanie"
SEEDS = range(16)
TOL = 1e-9


def _exact(scn):
    sol = solve(scn)
    assert sol.method == EXACT, "test własności wymaga pełnego przeszukania"
    return sol


@pytest.fixture(scope="module", params=SEEDS, ids=lambda s: f"dom{s}")
def home(request):
    return random_home(request.param)


# --- Wartości i granice -------------------------------------------------------------------------------


def test_metric_bounds(home):
    sol = _exact(home)
    cap = home.rubric.model.impact_cap.value
    for i, m in sol.problem.metrics.items():
        assert 0 <= m.Z <= 10 and 0 <= m.confidence <= 1 and 0 <= m.K <= 10
        assert m.R >= 0 and m.E >= 0
    for r in sol.evaluation.per.values():
        assert 0 <= r.I <= cap and r.r >= 0


def test_zones_respect_candidates_and_gate(home):
    sol = _exact(home)
    p, zo = sol.problem, sol.evaluation.zone_of
    gate = home.rubric.s1_gate.value
    for i in p.iot_order:
        z = zo[i]
        if p.metrics[i].zigbee:
            assert z == zo[p.hub]                      # Zigbee dziedziczy strefę huba
        else:
            assert z in p.candidates[i]
        if z == TRUSTED_ZONE:
            assert p.metrics[i].Z >= gate              # S1 tylko przy Z ≥ próg (także dla Zigbee – P2)


def test_exact_never_worse_than_heuristic(home):
    sol = _exact(home)
    assert sol.evaluation.J <= sol.heuristic_J + TOL


# --- Segmentacja względem płaskiej sieci --------------------------------------------------------------


def test_segmentation_never_increases_device_risk(home):
    # Komponent urządzenia po segmentacji ⊆ komponent w płaskiej sieci, a droga do Rdzenia po segmentacji
    # istnieje tylko przez wyjątek do NAS, który w płaskiej sieci też jest osiągalny – więc I i R_efekt nie rosną.
    sol = _exact(home)
    e, fl = sol.evaluation, sol.flat
    for i, r in e.per.items():
        assert r.I <= fl.per[i].I + TOL
        assert r.r <= fl.per[i].r + TOL
        assert r.n <= fl.per[i].n
        assert not r.core_reach or fl.per[i].core_reach
    assert e.sr <= fl.sr + TOL


# --- Ustawienia: λ i liczba sieci ---------------------------------------------------------------------


@pytest.mark.parametrize("seed", SEEDS)
def test_lambda_monotonicity(seed):
    # Optymalizacja parametryczna: przy rosnącym λ optymalne J nie maleje, liczba wyjątków nie rośnie,
    # a ryzyko nie maleje (dla λ₁ < λ₂: (λ₂ − λ₁)(f₂ − f₁) ≤ 0).
    prev = None
    for lam in (0.0, 0.5, 1.0, 2.0, 4.0):
        e = _exact(random_home(seed, lam=lam)).evaluation
        if prev is not None:
            assert e.J >= prev.J - TOL
            assert e.sf <= prev.sf
            assert e.sr >= prev.sr - TOL
        prev = e


@pytest.mark.parametrize("seed", SEEDS)
def test_more_networks_never_worse(seed):
    # Strefy przy 1 sieci ⊆ przy 2 ⊆ przy 3 – zbiór dopuszczalnych przydziałów rośnie, więc optimum nie rośnie.
    J = {n: _exact(random_home(seed, networks=n)).evaluation.J for n in (1, 2, 3)}
    assert J[3] <= J[2] + TOL <= J[1] + 2 * TOL


# --- Zaufanie urządzenia (Z) --------------------------------------------------------------------------


def test_higher_z_never_increases_optimal_j(home):
    base = _exact(home)
    for i in base.problem.iot_order:
        assert solve(home, {i: 1.0}).evaluation.J <= base.evaluation.J + TOL


def test_higher_z_never_removes_s1_candidate(home):
    base = prepare(home)
    for i in base.iot_order:
        p = prepare(home, {i: 1.0})
        for j in base.movable:
            assert set(base.candidates[j]) <= set(p.candidates[j])


def test_more_trusted_device_is_not_isolated_more(home):
    # „Wyższe Z nie pogarsza strefy” w sensie modelu: urządzenie bardziej zaufane nie jest silniej izolowane.
    # J = w·(1 + Iᵢ) + reszta, w = Rᵢ·Eᵢ maleje ze wzrostem Z; przy tym samym zbiorze stref kandydujących
    # z optymalności obu rozwiązań: (w₁ − w₂)(I₁ − I₂) ≤ 0, więc Iᵢ nie maleje.
    base = _exact(home)
    for i in base.problem.iot_order:
        sol = solve(home, {i: 1.0})
        if sol.problem.candidates != base.problem.candidates:
            continue  # przekroczony próg S1 – nowa strefa w zbiorze dopuszczalnym, argument nie obowiązuje
        assert sol.evaluation.per[i].I >= base.evaluation.per[i].I - TOL


def test_higher_z_can_move_valuable_target_out_of_s1():
    # Znane zachowanie (docs/model.md §9): dosłowna wersja „wyższe Z nie przenosi do strefy o mniejszym zaufaniu”
    # NIE zachodzi. Mały dom (losowy, ziarno 101), λ = 1: zamek z Z + 1 przechodzi z S1 do S2 – jego własne ryzyko
    # maleje, ale K = 10 nadal podnosi I sąsiadów, więc optimum odsuwa cenny cel od strefy S1 (I zamka przy tym rośnie).
    scn = scenario(random_home_devices(101), lam=1.0)
    base, up = solve(scn), solve(scn, {"d0_lock": 1.0})
    assert base.method == EXACT and up.problem.candidates == base.problem.candidates
    assert base.assignment["d0_lock"] == "S1" and up.assignment["d0_lock"] == "S2"
    assert up.evaluation.J < base.evaluation.J
    assert up.evaluation.per["d0_lock"].I >= base.evaluation.per["d0_lock"].I


# --- Atrybuty i proweniencja --------------------------------------------------------------------------


def _devices_for_all_archetypes():
    return [{"id": k, "archetype": k, "room": "sal"} for k in ARCHETYPES]


def test_unknown_provenance_never_increases_z():
    scn = scenario(_devices_for_all_archetypes())
    for d in scn.devices:
        a = scn.arch(d)
        z0 = trust_score(scn, d).Z
        for ck, at in a.attributes.items():
            attrs = dict(a.attributes)
            attrs[ck] = replace(at, provenance=type(at.provenance)("unknown"))
            s2 = replace(scn, archetypes={**scn.archetypes, a.key: replace(a, attributes=attrs)})
            assert trust_score(s2, d).Z <= z0 + TOL


def test_better_tested_value_never_decreases_z():
    scn = scenario(_devices_for_all_archetypes())
    for d in scn.devices:
        z0 = trust_score(scn, d).Z
        for ck, crit in RUBRIC.criteria.items():
            eff = next(c for c in trust_score(scn, d).criteria if c.criterion == ck)
            for lk, lv in crit.levels.items():
                d2 = replace(d, overrides={**d.overrides, ck: lk})
                z = trust_score(scn, d2).Z
                if lv.points >= eff.points:
                    assert z >= z0 - TOL
                else:
                    assert z < z0


def test_weight_scale_invariance(ref):
    # Z = Σ wᵢ·pᵢ / Σ wᵢ – przemnożenie wszystkich wag przez stałą nie zmienia oceny ani przydziału.
    scn = ref
    params = parameters(ref)
    for ck in ref.rubric.criteria:
        p = params[f"weight.{ck}"]
        scn = p.apply(scn, p.value(ref) * 2.5)
    a, b = solve(ref), solve(scn)
    assert b.assignment == a.assignment
    assert b.evaluation.J == pytest.approx(a.evaluation.J)


# --- Struktura systemu --------------------------------------------------------------------------------


@pytest.mark.parametrize("seed", SEEDS)
def test_adding_device_never_decreases_optimal_j(seed):
    # Obcięcie dowolnego przydziału n+1 urządzeń do n urządzeń nie zwiększa żadnego składnika J,
    # a zbiór stref kandydujących pozostałych urządzeń może tylko urosnąć – więc J*(n) ≤ J*(n+1).
    devices = random_home_devices(seed)
    full = _exact(scenario(devices))
    smaller = _exact(scenario(devices[:-1]))
    assert smaller.evaluation.J <= full.evaluation.J + TOL


@pytest.mark.parametrize("seed", SEEDS)
def test_device_order_and_rooms_do_not_matter(seed):
    # Pomieszczenie jest tylko etykietą, a kolejność urządzeń wpływa najwyżej na wybór między remisami.
    devices = random_home_devices(seed)
    base = _exact(scenario(devices))
    moved = [{**d, "room": "gab"} for d in reversed(devices)]
    other = _exact(scenario(moved))
    assert other.evaluation.J == pytest.approx(base.evaluation.J)
    assert set(other.evaluation.per) == set(base.evaluation.per)


def test_determinism_of_experiments(ref):
    a = summary(ref, ["impact_cap", "s1_gate"])
    b = summary(ref, ["impact_cap", "s1_gate"])
    assert [(r.param.name, [(k, o.J, o.zones) for k, o in r.outcomes]) for r in a.rows] == \
           [(r.param.name, [(k, o.J, o.zones) for k, o in r.outcomes]) for r in b.rows]


# --- Monotoniczność względem współczynników modelu ----------------------------------------------------


@pytest.mark.parametrize("seed", [0, 3, 7])
def test_coefficient_monotonicity_random_homes(seed):
    # Dla ustalonego przydziału J jest monotoniczne w każdym parametrze z direction ≠ 0, a zbiór dopuszczalnych
    # przydziałów od nich nie zależy (albo zmienia się w tę samą stronę) – więc optimum też (Param.direction).
    sm = summary(random_home(seed))
    assert sm.baseline.method == EXACT
    bad = {r.param.name: r.violations(sm.baseline) for r in sm.rows if r.violations(sm.baseline)}
    assert not bad


@pytest.mark.slow
@pytest.mark.parametrize("name", ["dom_rodzinny.yaml", "dom_audyt.yaml"])
def test_coefficient_monotonicity_scenarios(name):
    sm = summary(load_scenario(SCENARIOS / name))
    assert sm.baseline.method == EXACT
    bad = {r.param.name: r.violations(sm.baseline) for r in sm.rows if r.violations(sm.baseline)}
    assert not bad


def test_directions_documented(ref):
    # Parametry bez gwarancji kierunku: tylko wagi kryteriów (Z jest średnią ważoną, waga przesuwa Z w obie strony).
    undirected = {n for n, p in parameters(ref).items() if p.direction == 0}
    assert undirected == {f"weight.{c}" for c in ref.rubric.criteria}


def test_analysis_of_random_homes_is_consistent(home):
    an = analyze(home)
    assert an.kpis.risk <= an.kpis.flat_risk + TOL
    assert an.kpis.core_reach <= an.kpis.core_reach_flat
    assert an.kpis.J == pytest.approx(an.kpis.risk + home.settings.lam * an.kpis.exceptions)
