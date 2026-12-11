"""Wynik analizy scenariusza: przydział, KPI, lista wyjątków, weryfikacja i uzasadnienia."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .evaluate import CORE, FLAT, NO_HUB, TRUSTED_ZONE, Evaluation, Problem, evaluate
from .flows import Flow, exception_direction
from .schema import Device, Scenario
from .scoring import confidence_label, exposure_mode
from .solver import Solution, exhaustive, sensitivity, solve

EXTRA_ZONE_LABELS = {FLAT: "płaska sieć", NO_HUB: "brak huba"}
EXPOSURE_REASONS = {
    "zigbee": "urządzenie radiowe Zigbee, zasięg lokalny",
    "cloud": "dostęp zdalny przez chmurę",
    "vpn": "dostęp zdalny tylko przez VPN",
    "none": "bez dostępu zdalnego",
}


@dataclass(frozen=True)
class Kpis:
    flat_risk: float          # ryzyko łączne w płaskiej sieci
    risk: float               # ryzyko łączne po segmentacji
    exceptions: int
    reduction_pct: float
    blast_flat: float         # średni promień rażenia (liczba osiągalnych urządzeń)
    blast: float
    core_reach_flat: int      # urządzenia IoT z drogą do Rdzenia
    core_reach: int
    iot_devices: int
    J: float


@dataclass(frozen=True)
class ExceptionEntry:
    device: str
    flow: Flow
    zone: str
    direction: str


@dataclass(frozen=True)
class Verification:
    combinations: int
    skipped: bool
    optimum_J: float | None
    solution_J: float
    differing: tuple[str, ...]   # urządzenia przydzielone inaczej niż w optimum

    @property
    def gap(self) -> float | None:
        return None if self.optimum_J is None else self.solution_J - self.optimum_J

    @property
    def is_optimal(self) -> bool | None:
        return None if self.gap is None else self.gap < 1e-6


@dataclass
class Analysis:
    scenario: Scenario
    solution: Solution
    kpis: Kpis
    exceptions: list[ExceptionEntry]
    sensitivity: dict[str, str] | None = None
    verification: Verification | None = None
    warnings: list[str] = field(default_factory=list)

    @property
    def problem(self) -> Problem:
        return self.solution.problem

    @property
    def assignment(self) -> dict[str, str]:
        return self.solution.assignment

    @property
    def evaluation(self) -> Evaluation:
        return self.solution.evaluation

    @property
    def flat(self) -> Evaluation:
        return self.solution.flat

    def zone_label(self, zone: str) -> str:
        z = self.scenario.rubric.zones.get(zone)
        return z.label if z else EXTRA_ZONE_LABELS.get(zone, zone)

    def iot_devices(self) -> list[Device]:
        return [d for d in self.scenario.devices if not self.problem.metrics[d.id].core]

    def sorted_iot(self) -> list[Device]:
        """Urządzenia IoT od największego ryzyka efektywnego (stabilnie)."""
        per = self.evaluation.per
        return sorted(self.iot_devices(), key=lambda d: -per[d.id].r)

    def explain(self, device_id: str) -> dict[str, Any]:
        return explain(self, device_id)


def compute_kpis(scn: Scenario, sol: Solution) -> Kpis:
    iot = [d.id for d in scn.devices if not sol.problem.metrics[d.id].core]
    e, fl = sol.evaluation, sol.flat

    def avg(ev: Evaluation) -> float:
        return sum(ev.per[i].n for i in iot) / len(iot) if iot else 0.0

    return Kpis(
        flat_risk=fl.sr,
        risk=e.sr,
        exceptions=e.sf,
        reduction_pct=100 * (1 - e.sr / fl.sr) if fl.sr else 0.0,
        blast_flat=avg(fl),
        blast=avg(e),
        core_reach_flat=sum(1 for i in iot if fl.per[i].core_reach),
        core_reach=sum(1 for i in iot if e.per[i].core_reach),
        iot_devices=len(iot),
        J=e.J,
    )


def exception_list(scn: Scenario, ev: Evaluation) -> list[ExceptionEntry]:
    out = []
    for d in scn.devices:
        p = ev.per.get(d.id)
        if p is None:
            continue
        for f in p.exceptions:
            out.append(ExceptionEntry(d.id, f, p.zone, exception_direction(f, p.zone)))
    return out


def verify(scn: Scenario, sol: Solution) -> Verification:
    x = exhaustive(sol.problem, scn.rubric.model.options.verify_limit)
    diff: tuple[str, ...] = ()
    if x.best is not None:
        diff = tuple(i for i in sol.problem.movable if x.best[i] != sol.assignment[i])
    return Verification(x.N, x.skipped, x.best_J, sol.evaluation.J, diff)


def analyze(scn: Scenario, *, with_sensitivity: bool = False, with_verification: bool = False) -> Analysis:
    """Pełna analiza scenariusza: ocena, przydział stref, KPI, wyjątki (opcjonalnie wrażliwość i weryfikacja)."""
    sol = solve(scn)
    return Analysis(
        scenario=scn,
        solution=sol,
        kpis=compute_kpis(scn, sol),
        exceptions=exception_list(scn, sol.evaluation),
        sensitivity=sensitivity(scn, sol) if with_sensitivity else None,
        verification=verify(scn, sol) if with_verification else None,
        warnings=list(scn.warnings),
    )


def explain(an: Analysis, device_id: str) -> dict[str, Any]:
    """Uzasadnienie oceny i strefy urządzenia (dane dla raportu i GUI)."""
    scn, p = an.scenario, an.problem
    d = scn.device(device_id)
    a = scn.arch(d)
    m = p.metrics[d.id]
    rub = scn.rubric
    base = {
        "device": d.id,
        "label": d.label,
        "archetype": a.name,
        "room": scn.rooms[d.room],
        "zone": an.evaluation.zone_of[d.id],
    }
    if m.core:
        n = sum(1 for r in an.evaluation.per.values() if r.core_reach)
        return {**base, "core": True, "iot_with_core_reach": n}

    res = an.evaluation.per[d.id]
    criteria = []
    for cs in m.trust.criteria:
        c = rub.criteria[cs.criterion]
        tested = cs.criterion in d.overrides
        criteria.append({
            "criterion": c.label,
            "value": c.levels[cs.value].label,
            "effective": c.levels[cs.effective].label,
            "provenance": cs.provenance.value,
            "provenance_label": cs.provenance.label,
            "points": cs.points,
            "weight": cs.weight,
            "source": c.source,
            "refs": list(c.refs),
            "level_note": c.levels[cs.effective].note,
            "attribute_note": None if tested else a.attributes[cs.criterion].note,
        })
    flows = []
    for f in p.flows[d.id]:
        status = "radio" if f.type == "radio" else "wyjątek" if f in res.exceptions else "dozwolony"
        flows.append({"type": f.type, "label": f.label, "port": f.port, "status": status})
    mode = exposure_mode(a, d)
    e_reason = (
        "funkcje wymagają chmury producenta" if mode == "cloud" and a.cloud == "only" else EXPOSURE_REASONS[mode]
    )
    mv = p.hub if m.zigbee else d.id
    alternatives = []
    if mv in p.movable:
        for z in p.candidates[mv]:
            ev = evaluate(p, {**an.assignment, mv: z})
            alternatives.append({"zone": z, "risk": ev.sr, "exceptions": ev.sf, "J": ev.J,
                                 "chosen": z == an.assignment[mv]})
    s1_blocked_by: list[str] = []
    if mv in p.movable and TRUSTED_ZONE in p.zones and TRUSTED_ZONE not in p.candidates[mv]:
        s1_blocked_by = list(p.gate_blockers[mv])
    return {
        **base,
        "core": False,
        "zigbee": m.zigbee,
        "confidence": m.confidence,
        "confidence_label": confidence_label(m.confidence),
        "criteria": criteria,
        "Z": m.Z,
        "K": m.K,
        "capabilities": [rub.capabilities[c].label for c in a.capabilities],
        "R": m.R,
        "E": m.E,
        "E_reason": e_reason,
        "I": res.I,
        "reachable": sorted(an.evaluation.reach(d.id), key=p.order.index),
        "core_paths": an.evaluation.graph.sink_paths(d.id),
        "r": res.r,
        "flows": flows,
        "alternatives": alternatives,
        "s1_gate": rub.s1_gate.value,
        "s1_blocked_by": s1_blocked_by,
        "sensitivity": (an.sensitivity or {}).get(d.id),
        "zone_inherited_from_hub": m.zigbee,
    }


__all__ = [
    "Analysis", "Kpis", "ExceptionEntry", "Verification", "analyze", "compute_kpis", "exception_list",
    "verify", "explain", "CORE",
]
