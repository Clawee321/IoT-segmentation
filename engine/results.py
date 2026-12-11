"""Wynik analizy scenariusza: ocena urządzeń, strefy z uzasadnieniem, wyjątki, ścieżki ataku i rekomendacje."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .flows import Flow, exception_direction, is_exception, required_flows
from .fmt import plural
from .rules import CORE, FLAT, NO_HUB, RULES, Assignment, AttackPaths, assign, attack_paths, nas_id
from .schema import Archetype, Device, Scenario
from .scoring import TrustScore, consequence, needs_cloud, trust_score

EXTRA_ZONE_LABELS = {FLAT: "płaska sieć", NO_HUB: "brak huba"}


@dataclass(frozen=True)
class DeviceResult:
    device: Device
    arch: Archetype
    trust: TrustScore | None      # None dla zasobów Rdzenia (nieoceniane)
    K: float
    weak: bool                    # urządzenie IoT z Z < próg – prawdopodobny punkt wejścia
    valuable: bool                # urządzenie IoT z K ≥ target_threshold – cenny cel
    assignment: Assignment
    flows: tuple[Flow, ...]
    exceptions: tuple[Flow, ...]

    @property
    def id(self) -> str:
        return self.device.id

    @property
    def Z(self) -> float | None:
        return None if self.trust is None else self.trust.Z

    @property
    def zone(self) -> str:
        return self.assignment.zone

    @property
    def core(self) -> bool:
        return self.arch.core

    @property
    def zigbee(self) -> bool:
        return self.arch.is_zigbee


@dataclass(frozen=True)
class ExceptionEntry:
    device: str
    flow: Flow
    zone: str
    direction: str


@dataclass
class Analysis:
    scenario: Scenario
    devices: dict[str, DeviceResult]
    exceptions: list[ExceptionEntry]
    paths: AttackPaths            # po segmentacji
    flat_paths: AttackPaths       # płaska sieć
    recommendations: list[str]
    warnings: list[str] = field(default_factory=list)

    @property
    def zones(self) -> tuple[str, ...]:
        """Strefy IoT dostępne przy danej liczbie sieci."""
        return self.scenario.available_zones

    def zone_label(self, zone: str) -> str:
        z = self.scenario.rubric.zones.get(zone)
        return z.label if z else EXTRA_ZONE_LABELS.get(zone, zone)

    def iot(self) -> list[DeviceResult]:
        return [r for r in self.devices.values() if not r.core]

    def members(self, zone: str) -> list[DeviceResult]:
        return [r for r in self.devices.values() if r.zone == zone]

    def summary(self) -> dict[str, int]:
        iot = self.iot()
        return {
            "iot_devices": len(iot),
            "weak_devices": sum(r.weak for r in iot),
            "valuable_targets": sum(r.valuable for r in iot),
            "exceptions": len(self.exceptions),
            "pairs_flat": len(self.flat_paths.pairs),
            "pairs": len(self.paths.pairs),
            "core_reach_flat": len(self.flat_paths.core_reach),
            "core_reach": len(self.paths.core_reach),
        }

    def explain(self, device_id: str) -> dict[str, Any]:
        return explain(self, device_id)


def _recommendations(scn: Scenario, devices: dict[str, DeviceResult], paths: AttackPaths) -> list[str]:
    """Wyjątki do NAS, które otwierają słabym urządzeniom drogę do Rdzenia – przydział ich nie usunie."""
    out = []
    reach = set(paths.core_reach)
    for r in devices.values():
        if r.core or not any(f.type == "nas" for f in r.exceptions):
            continue
        weak = [i for i in reach if devices[i].zone == r.zone]
        if not weak:
            continue
        names = ", ".join(scn.device(i).label for i in sorted(weak, key=list(devices).index))
        out.append(
            f"Wyjątek do NAS urządzenia „{r.device.label}” ({r.zone}) daje drogę do Rdzenia "
            f"{len(weak)} {plural(len(weak), 'słabemu urządzeniu', 'słabym urządzeniom', 'słabym urządzeniom')}: "
            f"{names}. Reguły przydziału tego nie zmienią – rozważ rezygnację z zapisu/odtwarzania z NAS "
            f"dla tego urządzenia."
        )
    return out


def analyze(scn: Scenario) -> Analysis:
    """Analiza scenariusza: ocena, przydział stref regułami, wyjątki przepływów, ścieżki ataku przed i po."""
    rub = scn.rubric
    gate, target = rub.s1_gate.value, rub.target_threshold.value
    trust = {d.id: trust_score(scn, d) for d in scn.devices if not scn.arch(d).core}
    asg = assign(scn, {i: t.Z for i, t in trust.items()})

    devices: dict[str, DeviceResult] = {}
    exceptions: list[ExceptionEntry] = []
    for d in scn.devices:
        a = scn.arch(d)
        K = consequence(scn, a)
        zone = asg[d.id].zone
        flows = required_flows(scn, d)
        policy = rub.zones.get(zone)
        exc = tuple(f for f in flows if policy is not None and policy.iot and is_exception(f, policy))
        t = trust.get(d.id)
        devices[d.id] = DeviceResult(
            device=d, arch=a, trust=t, K=K,
            weak=t is not None and t.Z < gate,
            valuable=not a.core and K >= target,
            assignment=asg[d.id], flows=flows, exceptions=exc,
        )
        exceptions += [ExceptionEntry(d.id, f, zone, exception_direction(f, zone)) for f in exc]

    zones = {i: r.zone for i, r in devices.items()}
    weak = {i for i, r in devices.items() if r.weak}
    valuable = {i for i, r in devices.items() if r.valuable}
    nas_users = {i for i, r in devices.items() if any(f.type == "nas" for f in r.exceptions)}
    paths = attack_paths(scn, zones, weak, valuable, nas_users)
    flat = attack_paths(scn, zones, weak, valuable, nas_users, flat=True)
    return Analysis(
        scenario=scn, devices=devices, exceptions=exceptions, paths=paths, flat_paths=flat,
        recommendations=_recommendations(scn, devices, paths), warnings=list(scn.warnings),
    )


def explain(an: Analysis, device_id: str) -> dict[str, Any]:
    """Uzasadnienie oceny i strefy urządzenia (dane dla raportu i GUI)."""
    scn, rub = an.scenario, an.scenario.rubric
    r = an.devices[device_id]
    d, a, asg = r.device, r.arch, r.assignment
    base = {
        "device": d.id, "label": d.label, "archetype": a.name, "room": scn.rooms[d.room],
        "zone": r.zone, "zone_label": an.zone_label(r.zone),
        "rule": asg.rule, "rule_label": RULES[asg.rule], "reason": asg.reason,
    }
    if r.core:
        nas = nas_id(scn)
        return {**base, "core": True,
                "weak_with_core_reach": list(an.paths.core_reach) if d.id == nas else []}

    criteria = []
    for cs in r.trust.criteria:  # type: ignore[union-attr]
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
    for f in r.flows:
        status = "radio" if f.type == "radio" else "wyjątek" if f in r.exceptions else "dozwolony"
        flows.append({"type": f.type, "label": f.label, "port": f.port, "status": status})
    return {
        **base,
        "core": False,
        "zigbee": r.zigbee,
        "needs_cloud": None if r.zigbee else needs_cloud(a, d),
        "criteria": criteria,
        "Z": r.Z,
        "Z_used": asg.z_used,
        "weakest": asg.weakest,
        "K": r.K,
        "capabilities": [rub.capabilities[c].label for c in a.capabilities],
        "weak": r.weak,
        "valuable": r.valuable,
        "s1_gate": rub.s1_gate.value,
        "near_gate": asg.near_gate,
        "fallback": asg.fallback,
        "flows": flows,
        "attackers": an.paths.attackers_of(d.id),
        "attackers_flat": len(an.flat_paths.attackers_of(d.id)),
        "targets": an.paths.targets_of(d.id),
        "core_reach": d.id in an.paths.core_reach,
    }


__all__ = ["Analysis", "DeviceResult", "ExceptionEntry", "analyze", "explain", "CORE"]
