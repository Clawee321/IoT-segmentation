"""Scenariusze wbudowane: każdy profilowany pod jeden problem (docs/model.md §10).

dom_rodzinny – NAS jako ujście do Rdzenia i dostęp zdalny (scenariusz referencyjny), kawalerka – jedna sieć IoT,
mieszkanie_zigbee – hub jako punkt koncentracji i poprawka P2, dom_audyt – proweniencja `tested`,
dom_wielopokoleniowy – skala (tylko heurystyka) i nasycenie wpływu I.
"""

from __future__ import annotations

import time
from dataclasses import replace

import pytest
import yaml

from engine import ModelOptions, analyze, load_scenario
from engine.evaluate import TRUSTED_ZONE, prepare
from engine.experiments import sweep
from engine.schema import build_scenario
from engine.solver import solve

from .conftest import SCENARIOS

ALL = sorted(p.name for p in SCENARIOS.glob("*.yaml"))
EXPECTED = ["dom_audyt.yaml", "dom_rodzinny.yaml", "dom_wielopokoleniowy.yaml", "kawalerka.yaml",
            "mieszkanie_zigbee.yaml"]
SMALL = [n for n in EXPECTED if n != "dom_wielopokoleniowy.yaml"]


def load(name: str):
    return load_scenario(SCENARIOS / name)


def test_builtin_scenarios():
    assert ALL == EXPECTED


@pytest.mark.parametrize("name", ALL)
def test_scenario_loads_without_warnings_and_segmentation_helps(name):
    scn = load(name)
    assert not scn.warnings
    an = analyze(scn)
    K = an.kpis
    assert K.risk <= K.flat_risk + 1e-9
    assert K.core_reach <= K.core_reach_flat
    assert K.blast <= K.blast_flat
    assert K.reduction_pct > 0


@pytest.mark.parametrize("name", SMALL)
def test_small_scenarios_are_optimal(name):
    an = analyze(load(name), with_verification=True)
    assert an.solution.method == "pełne przeszukanie"
    assert not an.verification.skipped and an.verification.is_optimal


def test_scenarios_differ_in_router_and_size():
    nets = {n: load(n).settings.iot_networks for n in EXPECTED}
    assert set(nets.values()) == {1, 2, 3}
    sizes = sorted(len(load(n).devices) for n in EXPECTED)
    assert sizes[0] < 10 and sizes[-1] > 60


# --- dom_rodzinny: NAS jako ujście do Rdzenia, dostęp zdalny -------------------------------------------


def test_family_home_reference_case(ref):
    assert len(ref.devices) == 20 and len(ref.rooms) == 7
    an = analyze(ref)
    m = an.problem.metrics
    # Ta sama klasa kamer, różny dostęp zdalny: E = 0,55 (VPN) i 1 (chmura).
    assert (m["kamera_wejscie"].E, m["kamera_ogrod"].E) == (0.55, 1.0)
    nas_users = {x.device for x in an.exceptions if x.flow.type == "nas"}
    assert nas_users == {"kamera_wejscie", "kamera_ogrod", "tv"}
    assert an.kpis.core_reach > 0                       # wyjątki do NAS dają drogę do Rdzenia sąsiadom w strefie


def test_family_home_nas_exceptions_are_not_reduced_by_lambda(ref):
    # Wyjątków do NAS nie usuwa żaden przydział (NAS jest w Rdzeniu) – λ zmienia przydział dopiero powyżej 8.
    sw = sweep(ref, "lambda", [0, 1, 2, 4, 8, 10])
    assert [o.exceptions for o in sw.points] == [5, 5, 5, 5, 5, 4]
    assert len(sw.thresholds) == 1 and 8 < sw.thresholds[0].lo < 8.5
    # Rezygnacja z NAS w urządzeniach (zmiana konfiguracji, nie przydziału) usuwa drogi do Rdzenia.
    no_nas = replace(ref, devices=tuple(replace(d, nas=False) for d in ref.devices))
    assert analyze(no_nas).kpis.core_reach == 0


# --- kawalerka: jedna sieć IoT ------------------------------------------------------------------------


def test_studio_one_network():
    scn = load("kawalerka.yaml")
    an = analyze(scn)
    assert an.problem.zones == ("S3",) and set(an.assignment.values()) == {"S3"}
    assert an.solution.combinations == 1
    # Zamek dzieli strefę z tanią kamerą chmurową.
    assert "kamera_zwierzeta" in an.evaluation.reach("zamek")
    # Sterowanie z Rdzenia (casting, mDNS) w kwarantannie wymaga wyjątków.
    cli = {x.device for x in an.exceptions if x.flow.type == "cli"}
    assert cli == {"tv", "glosnik"}
    # Router z 2 i 3 sieciami IoT daje mniejsze ryzyko.
    risks = [analyze(scn.with_settings(iot_networks=k)).kpis.risk for k in (1, 2, 3)]
    assert risks[0] > risks[1] >= risks[2]


# --- mieszkanie_zigbee: hub jako punkt koncentracji, poprawka P2 --------------------------------------


def test_zigbee_flat_weak_sensor_blocks_hub():
    scn = load("mieszkanie_zigbee.yaml")
    p = prepare(scn)
    assert p.zones == ("S1", "S3")
    assert p.metrics["czujnik_kuchnia_stary"].Z == pytest.approx(5.5)
    assert p.gate_blockers["hub"] == ("czujnik_kuchnia_stary",)
    an = analyze(scn)
    zo = an.evaluation.zone_of
    assert zo["hub"] == "S3" and all(zo[z] == "S3" for z in p.zigbee_ids)
    # W kwarantannie aplikacja lokalna huba wymaga wyjątku z Rdzenia.
    assert {x.flow.type for x in an.exceptions if x.device == "hub"} >= {"cli"}
    # Hub z siecią Zigbee to jedna jednostka izolacji o ΣK > 40 (dzielnik I): sama podnosi I sąsiada o ponad 1.
    group_k = p.metrics["hub"].K + sum(p.metrics[z].K for z in p.zigbee_ids)
    assert group_k > scn.rubric.model.impact_k_divisor.value
    assert an.evaluation.per["kamera_przedpokoj"].I > 1


def test_zigbee_flat_without_weak_sensor_or_p2():
    scn = load("mieszkanie_zigbee.yaml")
    fixed = replace(scn, devices=tuple(replace(d, overrides={}) for d in scn.devices))
    assert analyze(fixed).evaluation.zone_of["hub"] == TRUSTED_ZONE
    # Prototyp (bez P2) sprawdza tylko Z huba.
    assert "S1" in prepare(scn.with_options(ModelOptions.prototype())).candidates["hub"]


# --- dom_audyt: proweniencja `tested` -----------------------------------------------------------------


def test_audit_measured_and_unmeasured_pairs():
    an = analyze(load("dom_audyt.yaml"), with_verification=True)
    m, zo = an.problem.metrics, an.evaluation.zone_of
    assert (m["tv_salon"].Z, m["tv_sypialnia"].Z) == (pytest.approx(6.35), pytest.approx(5.35))
    assert (m["pralka"].Z, m["zmywarka"].Z) == (pytest.approx(6.45), pytest.approx(5.45))
    assert (m["kamera_salon"].Z, m["kamera_garaz"].Z) == (pytest.approx(2.3), pytest.approx(0.3))
    # Pomiar przenosi egzemplarz ponad próg S1, a niezmierzony bliźniak zostaje poza S1.
    for measured, twin in (("tv_salon", "tv_sypialnia"), ("pralka", "zmywarka")):
        assert zo[measured] == TRUSTED_ZONE and zo[twin] != TRUSTED_ZONE
    # Pomiar usuwa „unknown” (szyfrowanie) i podnosi pewność oceny.
    assert m["kamera_salon"].confidence == pytest.approx(0.4)   # cred + enc (wagi 0,2 + 0,2) sprawdzone
    assert m["kamera_garaz"].confidence == 0
    # Pomiar może też obniżyć ocenę.
    assert m["zamek"].Z == pytest.approx(8.5) and m["kamera_wejscie"].Z == pytest.approx(8.4)
    assert any(c["provenance"] == "tested" for c in an.explain("tv_salon")["criteria"])


def test_audit_assignment_is_fragile_at_the_gate():
    # Urządzenia tuż nad progiem (6,35 i 6,45): próg S1 + 0,5 zmienia przydział.
    sw = sweep(load("dom_audyt.yaml"), "s1_gate", [6, 6.5])
    assert sw.thresholds and 6.35 <= sw.thresholds[0].hi + 1e-9 and sw.thresholds[0].lo <= 6.45


# --- dom_wielopokoleniowy: wydajność i nasycenie I ----------------------------------------------------


@pytest.fixture(scope="module")
def big():
    return load("dom_wielopokoleniowy.yaml")


def test_big_house_size(big):
    assert len(big.devices) >= 60 and len(big.rooms) >= 16


def test_big_house_uses_heuristic_quickly(big):
    t = time.perf_counter()
    sol = solve(big)
    dt = time.perf_counter() - t
    assert sol.method == "heurystyka" and sol.combinations > 10**11
    assert dt < 5.0, f"rozwiązanie dużego domu trwało {dt:.2f} s"


def test_big_house_impact_saturates(big):
    # W4: w zatłoczonej strefie I osiąga limit – ΣK osiągalnych / 40 + 1 przekracza 3.
    an = analyze(big)
    cap = big.rubric.model.impact_cap.value
    saturated = [i for i, r in an.evaluation.per.items() if r.I >= cap - 1e-9]
    assert len(saturated) >= 20


def test_big_house_verification_is_skipped(big):
    an = analyze(big, with_verification=True)
    assert an.verification.skipped and an.verification.is_optimal is None


def test_big_house_two_networks_exact_and_not_better_than_three(big):
    two = solve(big.with_settings(iot_networks=2))
    three = solve(big)
    assert two.method == "pełne przeszukanie"
    assert three.evaluation.J <= two.evaluation.J + 1e-9


@pytest.mark.slow
def test_big_house_heuristic_is_robust_to_seeds(big):
    # Brak pełnego przeszukania – sprawdzamy, czy więcej startów z innymi ziarnami nie znajduje lepszego J.
    base = solve(big).evaluation.J
    for seed in range(1, 11):
        opts = replace(big.rubric.model.options, seed=seed, random_starts=10)
        assert solve(big.with_options(opts)).evaluation.J >= base - 1e-9


@pytest.mark.slow
def test_big_house_full_analysis_time(big):
    t = time.perf_counter()
    an = analyze(big, with_sensitivity=True, with_verification=True)
    dt = time.perf_counter() - t
    assert set(an.sensitivity) == set(an.problem.movable)
    assert dt < 60.0, f"analiza z wrażliwością trwała {dt:.2f} s"


@pytest.mark.slow
def test_scaling_four_times_bigger_house(big):
    raw = yaml.safe_load((SCENARIOS / "dom_wielopokoleniowy.yaml").read_text(encoding="utf-8"))
    devices = []
    for k in range(4):
        for d in raw["devices"]:
            if k and d["archetype"] in ("hub", "nas"):
                continue
            devices.append({**d, "id": f"{d['id']}_{k}"})
    scn = build_scenario({**raw, "devices": devices}, big.rubric, big.archetypes)
    t = time.perf_counter()
    sol = solve(scn)
    dt = time.perf_counter() - t
    assert len(scn.devices) > 200 and sol.method == "heurystyka"
    assert sol.evaluation.sr <= sol.flat.sr
    assert dt < 30.0, f"rozwiązanie domu z {len(scn.devices)} urządzeniami trwało {dt:.2f} s"
