from __future__ import annotations

import json

import pytest

from engine import SchemaError, analyze, load_scenario
from engine.__main__ import main
from engine.experiments import (
    get_param, parameters, parse_values, run_point, summary, summary_to_csv, summary_to_markdown, sweep,
    sweep_to_csv, sweep_to_markdown, to_json,
)

from .conftest import SCENARIOS


def test_registry_covers_rubric(ref):
    names = set(parameters(ref))
    rub = ref.rubric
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
def test_apply_roundtrip_does_not_mutate_base(ref, name, value):
    p = get_param(ref, name)
    before = p.value(ref)
    scn = p.apply(ref, value)
    assert p.value(scn) == pytest.approx(value)
    assert p.value(ref) == before
    others = {n: q.value(ref) for n, q in parameters(ref).items() if n != name}
    assert {n: q.value(scn) for n, q in parameters(scn).items() if n != name} == others


def test_parameter_changes_reach_the_model(ref):
    # Każdy parametr naprawdę wpływa na obliczenia: zmiana o krok daje inne J dla przydziału bazowego
    # (próg S1 – inny zbiór stref kandydujących).
    from engine.evaluate import objective, prepare
    asg = analyze(ref).assignment
    p0 = prepare(ref)
    J0 = objective(p0, asg)
    for name, p in parameters(ref).items():
        if name in ("capability.media", "capability.client", "capability.data"):
            continue  # bez wpływu: media < mic w Smart TV, Rdzeń nie jest oceniany
        base = p.value(ref)
        v = base + 1 if p.mode == "abs" else base * 0.5
        if p.hi is not None and v > p.hi:
            v = base - 1
        if name == "s1_gate":
            v = 8  # między 6 a 7 nie ma Z żadnego urządzenia; 8 > 7,05 (Zigbee) blokuje S1 dla huba
        if name == "impact_cap":
            v = 1  # w przydziale bazowym maks. I = 1,7 – wyższy limit nie wiąże
        p1 = prepare(p.apply(ref, v))
        if name == "s1_gate":
            assert p1.candidates != p0.candidates
        else:
            assert objective(p1, asg) != pytest.approx(J0), name


def test_apply_rejects_out_of_range(ref):
    with pytest.raises(SchemaError):
        get_param(ref, "points.cred.forced").apply(ref, 11)
    with pytest.raises(SchemaError):
        get_param(ref, "lambda").apply(ref, -1)
    with pytest.raises(SchemaError):
        get_param(ref, "nie_ma_takiego")


def test_perturbations_and_grid(ref):
    rel = get_param(ref, "risk_k_slope")
    assert [v for _, v in rel.perturbations(0.06)] == pytest.approx([0.03, 0.045, 0.054, 0.066, 0.075, 0.09])
    ab = get_param(ref, "points.cred.forced")
    assert [v for _, v in ab.perturbations(10)] == [8, 9, 9.5]           # powyżej 10 obcięte
    assert [k for k, _ in ab.perturbations(10)] == [-3, -2, -1]
    lam = get_param(ref, "lambda")
    assert lam.grid(1.0)[0] == 0 and 1.0 in lam.grid(1.0)
    assert 0.06 in rel.grid(0.06)


def test_baseline_point_matches_analysis(ref):
    o = run_point(ref)
    an = analyze(ref)
    assert o.J == pytest.approx(an.kpis.J) and o.risk == pytest.approx(an.kpis.risk)
    assert o.exceptions == an.kpis.exceptions
    assert o.reduction_pct == pytest.approx(an.kpis.reduction_pct)
    assert o.zones == {i: an.evaluation.zone_of[i] for i in an.problem.iot_order}


def test_sweep_s1_gate_thresholds_match_device_scores(ref):
    # Progi zmiany przydziału przy progu S1 leżą przy Z urządzeń: Smart TV 5,35, Zigbee 7,05, głośnik 8,0,
    # kamery z RTSP 9,0 (pralka, Z = 5,45, nie zmienia strefy – próg bez skutku nie jest progiem przydziału).
    sw = sweep(ref, "s1_gate", [4, 5, 6, 7, 7.5, 8, 8.5, 9, 9.5])
    at = [t for t in sw.thresholds]
    assert len(at) == 4
    for t, z in zip(at, (5.35, 7.05, 8.0, 9.0)):
        assert t.lo <= z < t.hi + 1e-9 and t.hi - t.lo <= 0.01
    assert ("tv", "S1", "S2") in at[0].moved
    zigbee = {"hub", "czujnik_drzwi", "czujnik_ogrod", "czujnik_sypialnia", "lampa_salon", "lampa_kuchnia",
              "lampa_dziecko"}
    assert all(m[0] in zigbee | {"kamera_wejscie", "kamera_ogrod"} for m in at[1].moved)
    assert at[2].moved == (("glosnik", "S1", "S2"),)
    assert {m[0] for m in at[3].moved} == {"kamera_wejscie", "kamera_ogrod", "glosnik"}
    lo, hi = sw.stable_interval()
    assert lo <= 6 <= hi
    assert not sw.monotonicity_violations()


def test_sweep_without_refine_keeps_grid_interval(ref):
    sw = sweep(ref, "s1_gate", [5, 6], refine=False)
    assert [(t.lo, t.hi) for t in sw.thresholds] == [(5, 6)]


def test_sweep_lambda_monotone(ref):
    sw = sweep(ref, "lambda", [0, 0.5, 1, 2, 4])
    J = [o.J for o in sw.points]
    ex = [o.exceptions for o in sw.points]
    assert J == sorted(J) and ex == sorted(ex, reverse=True)
    assert not sw.monotonicity_violations()


def test_summary_subset():
    # Dom po audycie: λ i limit wpływu zmieniają przydział, waga kryterium „działanie bez internetu” – nie.
    sm = summary(load_scenario(SCENARIOS / "dom_audyt.yaml"), ["impact_cap", "weight.res", "lambda"])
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


def test_swap_of_interchangeable_devices_is_not_a_change(ref):
    # zarowka_ogrod, zarowka_sypialnia, zarowka_gabinet: ten sam archetyp i konfiguracja – zamiana stref nic nie zmienia.
    from engine.experiments import device_classes, diff_zones
    cls = device_classes(ref)
    before = {"zarowka_ogrod": "S2", "zarowka_sypialnia": "S3", "pralka": "S3"}
    swapped = {"zarowka_ogrod": "S3", "zarowka_sypialnia": "S2", "pralka": "S3"}
    assert diff_zones(before, swapped) and not diff_zones(before, swapped, cls)
    real = {"zarowka_ogrod": "S3", "zarowka_sypialnia": "S3", "pralka": "S3"}
    assert diff_zones(before, real, cls) == (("zarowka_ogrod", "S2", "S3"),)
    # Inna konfiguracja egzemplarza (nadpisanie) = inna klasa.
    from dataclasses import replace
    dev = tuple(replace(d, overrides={"cred": "forced"}) if d.id == "zarowka_ogrod" else d for d in ref.devices)
    cls2 = device_classes(replace(ref, devices=dev))
    assert cls2["zarowka_ogrod"] != cls2["zarowka_sypialnia"]
    assert len(diff_zones(before, swapped, cls2)) == 2


def test_summary_rejects_unknown(ref):
    with pytest.raises(SchemaError):
        summary(ref, ["impact_cap", "zle"])


def test_sweep_exports(ref):
    sw = sweep(ref, "impact_cap", [0.5, 3])   # limit 0,5 wiąże – przydział inny niż bazowy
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
    assert main([str(SCENARIOS / "dom_rodzinny.yaml"), "--sweep", "impact_cap", "--values", "1.5,3", "-f", "json"]) == 0
    d = json.loads(capsys.readouterr().out)
    assert d["param"]["name"] == "impact_cap" and [p["value"] for p in d["points"]] == [1.5, 3]


def test_cli_sweep_list_and_subset(capsys):
    assert main([str(SCENARIOS / "kawalerka.yaml"), "--sweep", "list"]) == 0
    assert "`impact_k_divisor`" in capsys.readouterr().out
    assert main([str(SCENARIOS / "kawalerka.yaml"), "--sweep", "s1_gate,lambda", "-f", "csv"]) == 0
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
    assert main([str(SCENARIOS / "dom_rodzinny.yaml"), *args]) == 2
    assert capsys.readouterr().err.startswith("Błędy w danych wejściowych")
