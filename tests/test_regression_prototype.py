"""Test regresji: dom7 i jego warianty muszą dawać wyniki zgodne z prototypem.

Wyniki referencyjne: tests/fixtures/prototype_dom7.json, generowane przez
`node tools/extract_prototype_reference.mjs` bezpośrednio z prototypu HTML.

* Tryb zgodności (ModelOptions.prototype()) – pełna zgodność 1:1, łącznie z tekstem CSV,
  Markdown, nftables i analizą wrażliwości.
* Tryb domyślny (poprawki P1–P5) – zgodność, z wyjątkiem różnic opisanych w KNOWN_DIFFERENCES
  i w docs/model.md („Różnice względem prototypu”).
"""

from __future__ import annotations

import pytest

from engine import ModelOptions, analyze, load_scenario, to_csv, to_markdown, to_nftables
from engine.results import verify

from .conftest import SCENARIOS, load_prototype_reference

CASES = load_prototype_reference()
TOL = 1e-9

# Przypadki, w których tryb domyślny celowo różni się od prototypu.
KNOWN_DIFFERENCES = {
    "dom7_k3_lam0": "P5: pełne przeszukanie znajduje optimum (J ≈ 75,96), heurystyka prototypu kończy w "
                    "minimum lokalnym (J ≈ 76,03) – trzeba jednocześnie zamienić strefy zamka i kamery w gabinecie",
}


def _scenario(case, options):
    scn = load_scenario(SCENARIOS / case["scenario"])
    scn = scn.with_settings(lam=case["lam"], iot_networks=case["networks"])
    return scn.with_options(options) if options is not None else scn


def _flows(flows):
    return [(f["t"], f["lab"], f["port"]) for f in flows]


def _assert_matches(an, case):
    p, e, fl, K = an.problem, an.evaluation, an.flat, an.kpis
    assert dict(an.assignment) == case["assignment"]
    assert {i: list(c) for i, c in p.candidates.items()} == case["candidates"]
    assert list(p.movable) == case["movable"]
    for dev_id, ref in case["devices"].items():
        m = p.metrics[dev_id]
        for attr in ("Z", "K", "E", "R"):
            assert getattr(m, attr) == pytest.approx(ref[attr], abs=TOL), (dev_id, attr)
        assert m.confidence == pytest.approx(ref["conf"], abs=TOL), dev_id
        assert m.core == ref["core"] and m.zigbee == ref["zigbee"], dev_id
        assert e.zone_of[dev_id] == ref["zone"], dev_id
        assert [(f.type, f.label, f.port) for f in p.flows[dev_id]] == _flows(ref["flows"]), dev_id
        if "I" in ref:
            r = e.per[dev_id]
            assert r.I == pytest.approx(ref["I"], abs=TOL), dev_id
            assert r.r == pytest.approx(ref["r"], abs=TOL), dev_id
            assert r.n == ref["n"], dev_id
            assert r.core_reach == bool(ref["core_reach"]), dev_id
            assert [(f.type, f.label, f.port) for f in r.exceptions] == _flows(ref["exceptions"]), dev_id
            rf = fl.per[dev_id]
            assert rf.I == pytest.approx(ref["flat"]["I"], abs=TOL), dev_id
            assert rf.r == pytest.approx(ref["flat"]["r"], abs=TOL), dev_id
            assert rf.n == ref["flat"]["n"], dev_id
            assert rf.core_reach == bool(ref["flat"]["core_reach"]), dev_id
    assert e.sr == pytest.approx(case["sr"], abs=TOL)
    assert e.sf == case["sf"]
    assert e.J == pytest.approx(case["J"], abs=TOL)
    assert fl.sr == pytest.approx(case["flat_sr"], abs=TOL)
    k = case["kpis"]
    assert K.flat_risk == pytest.approx(k["fr"], abs=TOL)
    assert K.risk == pytest.approx(k["sr"], abs=TOL)
    assert K.exceptions == k["sf"]
    assert K.reduction_pct == pytest.approx(k["red"], abs=TOL)
    assert K.blast_flat == pytest.approx(k["bf"], abs=TOL)
    assert K.blast == pytest.approx(k["bs"], abs=TOL)
    assert K.core_reach_flat == k["cf"] and K.core_reach == k["cs"] and K.iot_devices == k["n"]
    assert [(x.device, x.flow.label, x.flow.type, x.direction, x.flow.port, x.zone) for x in an.exceptions] == [
        (x["device"], x["flow"], x["type"], x["dir"], x["port"], x["zone"]) for x in case["exception_list"]
    ]
    assert to_csv(an) == case["csv"]
    assert to_nftables(an) == case["nft"]
    assert to_markdown(an, extended=False) == case["md"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_prototype_mode_matches_prototype(case):
    an = analyze(_scenario(case, ModelOptions.prototype()), with_sensitivity=True)
    _assert_matches(an, case)
    assert an.sensitivity == case["sensitivity"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_prototype_mode_exhaustive_matches(case):
    scn = _scenario(case, ModelOptions.prototype())
    an = analyze(scn)
    v = verify(scn, an.solution)
    ref = case["exhaustive"]
    assert v.combinations == ref["N"]
    assert v.optimum_J == pytest.approx(ref["best_J"], abs=TOL)


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_default_mode_matches_or_difference_is_documented(case):
    an = analyze(_scenario(case, None))
    if case["name"] in KNOWN_DIFFERENCES:
        ref = case["exhaustive"]
        assert an.solution.method == "pełne przeszukanie"
        assert an.evaluation.J == pytest.approx(ref["best_J"], abs=TOL)
        assert an.evaluation.J < case["J"] - 1e-6
        assert dict(an.assignment) == ref["best_assignment"]
    else:
        _assert_matches(an, case)


def test_known_differences_refer_to_existing_cases():
    names = {c["name"] for c in CASES}
    assert set(KNOWN_DIFFERENCES) <= names
