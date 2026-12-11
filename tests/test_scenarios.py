"""Scenariusze etapu 2: mieszkanie, dom bez Zigbee i NAS, dom z monitoringiem, duży dom (wydajność)."""

from __future__ import annotations

import time
from dataclasses import replace

import pytest
import yaml

from engine import analyze, load_scenario
from engine.evaluate import TRUSTED_ZONE
from engine.schema import build_scenario
from engine.solver import solve

from .conftest import SCENARIOS

ALL = sorted(p.name for p in SCENARIOS.glob("*.yaml"))
NEW = ["mieszkanie.yaml", "dom_wifi.yaml", "dom_monitoring.yaml", "duzy_dom.yaml"]


def test_new_scenarios_present():
    assert set(NEW) <= set(ALL)


@pytest.mark.parametrize("name", ALL)
def test_scenario_loads_without_warnings_and_segmentation_helps(name):
    scn = load_scenario(SCENARIOS / name)
    assert not scn.warnings
    an = analyze(scn)
    K = an.kpis
    assert K.risk <= K.flat_risk + 1e-9
    assert K.core_reach <= K.core_reach_flat
    assert K.blast <= K.blast_flat
    if scn.settings.iot_networks > 1:
        assert K.reduction_pct > 0


@pytest.mark.parametrize("name", ["mieszkanie.yaml", "dom_wifi.yaml", "dom_monitoring.yaml"])
def test_small_new_scenarios_are_optimal(name):
    an = analyze(load_scenario(SCENARIOS / name), with_verification=True)
    assert an.solution.method == "pełne przeszukanie"
    assert not an.verification.skipped and an.verification.is_optimal


def test_mieszkanie_two_networks():
    an = analyze(load_scenario(SCENARIOS / "mieszkanie.yaml"))
    p, zo = an.problem, an.evaluation.zone_of
    assert p.zones == ("S1", "S3")
    gate = an.scenario.rubric.s1_gate.value
    for i in p.iot_order:
        assert zo[i] in ("S1", "S3")
        if p.metrics[i].Z < gate:
            assert zo[i] == "S3"                         # bez S2 słabe urządzenie może trafić tylko do kwarantanny
    # Hub z dostępem przez chmurę: przepływ chmurowy dozwolony w S1, bez wyjątku.
    assert zo["hub"] == "S1" and not an.evaluation.per["hub"].exceptions


def test_dom_wifi_without_hub_and_nas():
    an = analyze(load_scenario(SCENARIOS / "dom_wifi.yaml"))
    p = an.problem
    assert p.hub is None and p.nas is None and not p.zigbee_ids
    assert an.kpis.core_reach_flat == an.kpis.iot_devices and an.kpis.core_reach == 0
    assert not any(x.flow.type == "nas" for x in an.exceptions)
    # Kamera z dostępem przez VPN: ruch z Rdzenia dozwolony w S1, bez wyjątku.
    assert an.evaluation.zone_of["kamera_podjazd"] == TRUSTED_ZONE
    assert not an.evaluation.per["kamera_podjazd"].exceptions


def test_dom_monitoring_tested_overrides_and_nas():
    an = analyze(load_scenario(SCENARIOS / "dom_monitoring.yaml"))
    m = an.problem.metrics
    assert m["tv"].Z == pytest.approx(6.35) and "S1" in an.problem.candidates["tv"]
    assert m["zamek"].Z == pytest.approx(8.5)
    assert m["kamera_salon"].Z == pytest.approx(2.3)
    # Nadpisanie usuwa „unknown” (enc) i podnosi pewność oceny.
    assert m["kamera_salon"].confidence == pytest.approx(0.4)   # cred + enc (wagi 0,2 + 0,2) sprawdzone
    ex = an.explain("tv")
    assert any(c["provenance"] == "tested" for c in ex["criteria"])
    nas_users = {x.device for x in an.exceptions if x.flow.type == "nas"}
    assert nas_users == {"kamera_wejscie", "kamera_garaz", "kamera_ogrod", "tv"}
    assert an.kpis.core_reach > 0                          # wyjątki do NAS dają drogę do Rdzenia
    E = {i: m[i].E for i in ("kamera_wejscie", "kamera_garaz", "kamera_ogrod")}
    assert E == {"kamera_wejscie": 0.55, "kamera_garaz": 0.35, "kamera_ogrod": 1.0}


# --- Duży dom: wydajność -------------------------------------------------------------------------------


@pytest.fixture(scope="module")
def big():
    return load_scenario(SCENARIOS / "duzy_dom.yaml")


def test_big_house_size(big):
    assert len(big.devices) >= 60 and len(big.rooms) >= 14


def test_big_house_uses_heuristic_quickly(big):
    t = time.perf_counter()
    sol = solve(big)
    dt = time.perf_counter() - t
    assert sol.method == "heurystyka" and sol.combinations > 10**11
    assert dt < 5.0, f"rozwiązanie dużego domu trwało {dt:.2f} s"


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
    raw = yaml.safe_load((SCENARIOS / "duzy_dom.yaml").read_text(encoding="utf-8"))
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
