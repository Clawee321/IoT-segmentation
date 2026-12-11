from __future__ import annotations

import json

import pytest

from engine import SchemaError, analyze
from engine.__main__ import main
from engine.experiments import (
    get_param, parameters, parse_values, run_point, summary, summary_to_csv, summary_to_markdown, sweep,
    sweep_to_csv, sweep_to_markdown, to_json,
)

from .conftest import SCENARIOS


def test_registry_covers_rubric(dom7):
    names = set(parameters(dom7))
    rub = dom7.rubric
    assert {f"weight.{c}" for c in rub.criteria} <= names
    assert {f"points.{c}.{lv}" for c, cr in rub.criteria.items() for lv in cr.levels} <= names
    assert {f"capability.{k}" for k in rub.capabilities} <= names
    assert {f"exposure.{k}" for k in rub.model.exposure} <= names
    assert {"lambda", "s1_gate", "risk_base", "risk_k_slope", "impact_k_divisor", "impact_cap",
            "impact_core_bonus"} <= names


@pytest.mark.parametrize("name, value", [
    ("lambda", 2.5), ("weight.res", 0.3), ("points.enc.partial", 5), ("capability.video", 7), ("s1_gate", 7),
    ("risk_base", 0.5), ("risk_k_slope", 0.08), ("exposure.vpn", 0.7), ("impact_k_divisor", 30),
    ("impact_cap", 2), ("impact_core_bonus", 0.5),
])
def test_apply_roundtrip_does_not_mutate_base(dom7, name, value):
    p = get_param(dom7, name)
    before = p.value(dom7)
    scn = p.apply(dom7, value)
    assert p.value(scn) == pytest.approx(value)
    assert p.value(dom7) == before
    others = {n: q.value(dom7) for n, q in parameters(dom7).items() if n != name}
    assert {n: q.value(scn) for n, q in parameters(scn).items() if n != name} == others


def test_parameter_changes_reach_the_model(dom7):
    # Każdy parametr naprawdę wpływa na obliczenia: zmiana o krok daje inne J dla przydziału bazowego
    # (próg S1 – inny zbiór stref kandydujących).
    from engine.evaluate import objective, prepare
    asg = analyze(dom7).assignment
    p0 = prepare(dom7)
    J0 = objective(p0, asg)
    for name, p in parameters(dom7).items():
        if name in ("capability.media", "capability.client", "capability.data", "exposure.vpn"):
            continue  # w dom7 bez wpływu: media < mic w Smart TV, Rdzeń nie jest oceniany, brak urządzeń z VPN
        base = p.value(dom7)
        v = base + 1 if p.mode == "abs" else base * 0.5
        if p.hi is not None and v > p.hi:
            v = base - 1
        if name == "s1_gate":
            v = 8  # między 6 a 7 nie ma Z żadnego urządzenia; 8 > 7,05 (Zigbee) blokuje S1 dla huba
        if name == "impact_cap":
            v = 1  # w przydziale bazowym dom7 maks. I ≈ 1,45 – wyższy limit nie wiąże
        p1 = prepare(p.apply(dom7, v))
        if name == "s1_gate":
            assert p1.candidates != p0.candidates
        else:
            assert objective(p1, asg) != pytest.approx(J0), name


def test_apply_rejects_out_of_range(dom7):
    with pytest.raises(SchemaError):
        get_param(dom7, "points.cred.forced").apply(dom7, 11)
    with pytest.raises(SchemaError):
        get_param(dom7, "lambda").apply(dom7, -1)
    with pytest.raises(SchemaError):
        get_param(dom7, "nie_ma_takiego")


def test_perturbations_and_grid(dom7):
    rel = get_param(dom7, "risk_k_slope")
    assert [v for _, v in rel.perturbations(0.06)] == pytest.approx([0.03, 0.045, 0.054, 0.066, 0.075, 0.09])
    ab = get_param(dom7, "points.cred.forced")
    assert [v for _, v in ab.perturbations(10)] == [8, 9, 9.5]           # powyżej 10 obcięte
    assert [k for k, _ in ab.perturbations(10)] == [-3, -2, -1]
    lam = get_param(dom7, "lambda")
    assert lam.grid(1.0)[0] == 0 and 1.0 in lam.grid(1.0)
    assert 0.06 in rel.grid(0.06)


def test_baseline_point_matches_analysis(dom7):
    o = run_point(dom7)
    an = analyze(dom7)
    assert o.J == pytest.approx(an.kpis.J) and o.risk == pytest.approx(an.kpis.risk)
    assert o.exceptions == an.kpis.exceptions
    assert o.reduction_pct == pytest.approx(an.kpis.reduction_pct)
    assert o.zones == {i: an.evaluation.zone_of[i] for i in an.problem.iot_order}


def test_sweep_s1_gate_thresholds_match_device_scores(dom7):
    # Progi zmiany przydziału przy progu S1 leżą przy Z urządzeń: Smart TV 5,35, Zigbee 7,05, głośnik 8,0.
    sw = sweep(dom7, "s1_gate", [4, 5, 6, 7, 7.5, 8, 8.5, 9])
    at = [t for t in sw.thresholds]
    assert len(at) == 3
    for t, z in zip(at, (5.35, 7.05, 8.0)):
        assert t.lo <= z < t.hi + 1e-9 and t.hi - t.lo <= 0.01
    assert ("tv", "S1", "S2") in at[0].moved
    assert all(m[0] in {"hub", "czujnik_drzwi", "lampa_salon", "lampa_kuchnia", "czujnik_sypialnia",
                        "czujnik_lazienka", "lampa_lazienka"} for m in at[1].moved)
    assert at[2].moved == (("glosnik", "S1", "S2"),)
    assert sw.stable_interval() == (5.5, 7) or sw.stable_interval()[0] <= 6 <= sw.stable_interval()[1]
    assert not sw.monotonicity_violations()


def test_sweep_without_refine_keeps_grid_interval(dom7):
    sw = sweep(dom7, "s1_gate", [5, 6], refine=False)
    assert [(t.lo, t.hi) for t in sw.thresholds] == [(5, 6)]


def test_sweep_lambda_monotone(dom7):
    sw = sweep(dom7, "lambda", [0, 0.5, 1, 2, 4])
    J = [o.J for o in sw.points]
    ex = [o.exceptions for o in sw.points]
    assert J == sorted(J) and ex == sorted(ex, reverse=True)
    assert not sw.monotonicity_violations()


def test_summary_subset(dom7):
    sm = summary(dom7, ["impact_cap", "weight.res", "lambda"])
    rows = {r.param.name: r for r in sm.rows}
    cap = rows["impact_cap"]
    assert cap.change_below is not None and cap.change_below[1].value == pytest.approx(1.5)
    assert cap.change_above is None and cap.first_step == 3
    assert rows["weight.res"].first_step is None
    assert sm.ranked()[0].param.name in ("lambda", "impact_cap")
    md = summary_to_markdown(sm)
    assert "`impact_cap`" in md and "Parametry zmieniające przydział: 2 z 3." in md
    csv = summary_to_csv(sm).splitlines()
    assert csv[0].startswith("parametr;grupa;bazowa;krok;wartosc;J") and len(csv) == 1 + sum(len(r.outcomes) for r in sm.rows)
    d = json.loads(to_json(sm))
    assert d["baseline"]["value"] is None and len(d["rows"]) == 3


def test_swap_of_interchangeable_devices_is_not_a_change(dom7):
    # zarowka_salon, zarowka_sypialnia, zarowka_dziecko: ten sam archetyp i konfiguracja – zamiana stref nic nie zmienia.
    from engine.experiments import device_classes, diff_zones
    cls = device_classes(dom7)
    before = {"zarowka_salon": "S2", "zarowka_sypialnia": "S3", "pralka": "S3"}
    swapped = {"zarowka_salon": "S3", "zarowka_sypialnia": "S2", "pralka": "S3"}
    assert diff_zones(before, swapped) and not diff_zones(before, swapped, cls)
    real = {"zarowka_salon": "S3", "zarowka_sypialnia": "S3", "pralka": "S3"}
    assert diff_zones(before, real, cls) == (("zarowka_salon", "S2", "S3"),)
    # Inna konfiguracja egzemplarza (nadpisanie) = inna klasa.
    from dataclasses import replace
    dev = tuple(replace(d, overrides={"cred": "forced"}) if d.id == "zarowka_salon" else d for d in dom7.devices)
    cls2 = device_classes(replace(dom7, devices=dev))
    assert cls2["zarowka_salon"] != cls2["zarowka_sypialnia"]
    assert len(diff_zones(before, swapped, cls2)) == 2


def test_summary_rejects_unknown(dom7):
    with pytest.raises(SchemaError):
        summary(dom7, ["impact_cap", "zle"])


def test_sweep_exports(dom7):
    sw = sweep(dom7, "impact_cap", [1.5, 3])
    md = sweep_to_markdown(sw)
    assert "**(bazowa)**" in md and "## Progi zmiany przydziału" in md
    csv = sweep_to_csv(sw).splitlines()
    assert len(csv) == 3 and csv[0].split(";")[9:] == list(sw.baseline.zones)
    assert sum(1 for line in csv[1:] if line.split(";")[2] == "1") == 1
    d = json.loads(to_json(sw))
    assert d["param"]["name"] == "impact_cap" and len(d["points"]) == 2 and d["thresholds"]


@pytest.mark.parametrize("spec, expected", [
    ("0.1,0.2", [0.1, 0.2]), ("0,1;0,2", [0.1, 0.2]), ("1:2:0.5", [1, 1.5, 2]), ("0.02:0.06:0.02", [0.02, 0.04, 0.06]),
])
def test_parse_values(spec, expected):
    assert parse_values(spec) == pytest.approx(expected)


@pytest.mark.parametrize("spec", ["a,b", "1:0:1", "1:2", "1:2:0"])
def test_parse_values_errors(spec):
    with pytest.raises(SchemaError):
        parse_values(spec)


# --- CLI ----------------------------------------------------------------------------------------------


def test_cli_sweep_json(capsys):
    assert main([str(SCENARIOS / "dom7.yaml"), "--sweep", "impact_cap", "--values", "1.5,3", "-f", "json"]) == 0
    d = json.loads(capsys.readouterr().out)
    assert d["param"]["name"] == "impact_cap" and [p["value"] for p in d["points"]] == [1.5, 3]


def test_cli_sweep_list_and_subset(capsys):
    assert main([str(SCENARIOS / "mieszkanie.yaml"), "--sweep", "list"]) == 0
    assert "`impact_k_divisor`" in capsys.readouterr().out
    assert main([str(SCENARIOS / "mieszkanie.yaml"), "--sweep", "s1_gate,lambda", "-f", "csv"]) == 0
    assert capsys.readouterr().out.startswith("parametr;grupa")


@pytest.mark.parametrize("args", [
    ["--sweep", "impact_cap", "-f", "nft"],
    ["--sweep", "nieznany"],
    ["--sweep", "impact_cap", "--verify"],
    ["--sweep", "all", "--values", "1,2"],
    ["--values", "1,2"],
    ["--sweep", "impact_cap", "--values", "x"],
])
def test_cli_sweep_errors(capsys, args):
    assert main([str(SCENARIOS / "dom7.yaml"), *args]) == 2
    assert capsys.readouterr().err.startswith("Błędy w danych wejściowych")
