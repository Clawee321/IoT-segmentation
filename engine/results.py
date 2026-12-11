"""Wynik analizy scenariusza: ocena urządzeń, strefy z uzasadnieniem, decyzje przepływów, dane wychodzące z domu,
ścieżki ataku i rekomendacje."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .flows import (
    CONDITIONAL, EXCEPTION, FLOW_RULES, REJECTED, Flow, FlowDecision, FlowProfile, decide, exception_direction,
    required_flows,
)
from .fmt import plural
from .rules import CORE, FLAT, NO_HUB, RULES, Assignment, AttackPaths, assign, attack_paths, nas_id
from .schema import Archetype, Device, Scenario
from .scoring import TrustScore, Violation, consequence, effective_value, trust_score, violations

EXTRA_ZONE_LABELS = {FLAT: "płaska sieć", NO_HUB: "brak huba"}


@dataclass(frozen=True)
class DeviceResult:
    device: Device
    arch: Archetype
    trust: TrustScore | None      # None dla zasobów Rdzenia (nieoceniane)
    K: float
    weak: bool                    # urządzenie IoT z Z < próg albo z blokadą – prawdopodobny punkt wejścia
    valuable: bool                # urządzenie IoT z K ≥ target_threshold – cenny cel
    assignment: Assignment
    profile: FlowProfile
    decisions: tuple[FlowDecision, ...]
    blocked: tuple[Violation, ...] = ()   # niespełnione wymagania obowiązkowe (własne)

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

    @property
    def flows(self) -> tuple[Flow, ...]:
        return tuple(x.flow for x in self.decisions)

    @property
    def exceptions(self) -> tuple[Flow, ...]:
        return tuple(x.flow for x in self.decisions if x.status == EXCEPTION)

    @property
    def rejected(self) -> tuple[Flow, ...]:
        return tuple(x.flow for x in self.decisions if x.status == REJECTED)


@dataclass(frozen=True)
class FlowEntry:
    """Przepływ poza polityką strefy: przyznany wyjątek albo przepływ odrzucony."""
    device: str
    flow: Flow
    zone: str
    direction: str
    rule: str
    reason: str


@dataclass(frozen=True)
class DataOut:
    """Dane wrażliwe wysyłane z domu do chmury producenta."""
    device: str
    zone: str
    flow: Flow
    categories: tuple[str, ...]   # tylko kategorie wrażliwe
    enc: str | None               # efektywny poziom kryterium „enc” (None – brak kryterium w rubryce)
    enc_label: str | None
    weak_channel: bool            # szyfrowanie słabsze niż najlepszy poziom skali


@dataclass
class Analysis:
    scenario: Scenario
    devices: dict[str, DeviceResult]
    exceptions: list[FlowEntry]
    rejected: list[FlowEntry]
    data_out: list[DataOut]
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
            "blocked_devices": sum(bool(r.blocked) for r in iot),
            "exceptions": len(self.exceptions),
            "rejected": len(self.rejected),
            "conditional": sum(x.status == CONDITIONAL for r in iot for x in r.decisions),
            "sensitive_out": len(self.data_out),
            "sensitive_weak_channel": sum(x.weak_channel for x in self.data_out),
            "pairs_flat": len(self.flat_paths.pairs),
            "pairs": len(self.paths.pairs),
            "core_reach_flat": len(self.flat_paths.core_reach),
            "core_reach": len(self.paths.core_reach),
        }

    def explain(self, device_id: str) -> dict[str, Any]:
        return explain(self, device_id)


def _weak_by_zone(scn: Scenario, asg: dict[str, Assignment], weak: set[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for d in scn.devices:
        if d.id in weak:
            out.setdefault(asg[d.id].zone, []).append(d.id)
    return out


def _channel(scn: Scenario, device, flows: tuple[Flow, ...]) -> tuple[Flow, tuple[str, ...], str | None, str | None, bool] | None:
    """Przepływ do chmury z danymi wrażliwymi: (przepływ, kategorie wrażliwe, poziom enc, etykieta, słaby kanał)."""
    rub = scn.rubric
    cloud = next((f for f in flows if f.type == "cloud"), None)
    if cloud is None:
        return None
    sensitive = tuple(k for k in cloud.data if rub.data_categories[k].sensitive)
    if not sensitive:
        return None
    enc = rub.criteria.get("enc")
    if enc is None:
        return cloud, sensitive, None, None, False
    level = effective_value(scn, device, "enc")
    best = max(lv.points for lv in enc.levels.values())
    return cloud, sensitive, level, enc.levels[level].label, enc.levels[level].points < best


def _recommendations(an: "Analysis", weak_by_zone: dict[str, list[str]]) -> list[str]:
    """Co zrobić: blokady, najsłabsze ogniwo huba, odrzucone przepływy, dane wrażliwe, brakujące sieci IoT."""
    scn, rub, devices = an.scenario, an.scenario.rubric, an.devices
    lab = lambda i: scn.device(i).label  # noqa: E731
    out = []
    blocked = [r for r in an.iot() if r.blocked]
    if blocked:
        items = "; ".join(f"{r.device.label} ({', '.join(v.text(scn) for v in r.blocked)})" for r in blocked)
        out.append(f"Wymagania obowiązkowe EN 303 645 niespełnione (R3): {items}. Do czasu wymiany albo aktualizacji "
                   f"oprogramowania te urządzenia zostają w kwarantannie niezależnie od oceny Z.")
    for r in an.iot():
        a = r.assignment
        if a.weakest and a.rule in ("R3", "R4"):
            zb = sum(1 for x in an.iot() if x.zigbee)
            out.append(f"Hub „{r.device.label}” trafił do {r.zone} przez najsłabsze ogniwo: „{lab(a.weakest)}” "
                       f"({a.rule}). Wymiana albo pomiar tego urządzenia zmieni strefę huba i {zb} "
                       f"{plural(zb, 'urządzenia', 'urządzeń', 'urządzeń')} Zigbee.")
    for e in an.rejected:
        r = devices[e.device]
        if e.rule == "F2":
            fix = ("spełnij wymagania obowiązkowe (" + ", ".join(v.provision for v in r.blocked) + ")"
                   if r.blocked else "podnieś ocenę urządzenia (potwierdź atrybuty testem – proweniencja „tested”)")
            fix += " albo zrezygnuj z funkcji"
        else:
            others = [i for i in weak_by_zone.get(e.zone, []) if i != e.device]
            fix = (f"przenieś {plural(len(others), 'słabe urządzenie', 'słabe urządzenia', 'słabych urządzeń')} "
                   f"({', '.join(lab(i) for i in others)}) poza strefę {e.zone} albo zrezygnuj z funkcji")
        out.append(f"„{e.flow.label}” urządzenia „{r.device.label}” ({e.zone}) odrzucony ({e.rule}) – "
                   f"utrata funkcji. Aby go odzyskać bez drogi do Rdzenia: {fix}.")
    for x in an.data_out:
        if not x.weak_channel:
            continue
        cats = ", ".join(rub.data_categories[k].label for k in x.categories)
        out.append(f"„{lab(x.device)}” wysyła do chmury producenta dane wrażliwe ({cats}) przy szyfrowaniu: "
                   f"{x.enc_label} (F5) – segmentacja tego nie chroni; rozważ dostęp lokalny/VPN albo model "
                   f"z uwierzytelnionym szyfrowaniem.")
    for r in an.iot():
        a = r.assignment
        attackers = an.paths.attackers_of(r.id)
        if a.rule == "R7" and r.valuable and attackers:
            out.append(f"„{r.device.label}” (cenny cel) trafił do {r.zone} zamiast {a.intended} (R7: router ma "
                       f"{scn.settings.iot_networks} {plural(scn.settings.iot_networks, 'sieć', 'sieci', 'sieci')} IoT) "
                       f"i osiąga go {len(attackers)} "
                       f"{plural(len(attackers), 'słabe urządzenie', 'słabe urządzenia', 'słabych urządzeń')}. "
                       f"Dodatkowa sieć IoT ze strefą {a.intended} usunęłaby te ścieżki.")
    return out


def analyze(scn: Scenario) -> Analysis:
    """Analiza: klasyfikacja (Z, blokady), przepływy, przydział R0–R7, decyzje przepływów F1–F7, ścieżki ataku."""
    rub = scn.rubric
    gate, target = rub.s1_gate.value, rub.target_threshold.value
    iot = [d for d in scn.devices if not scn.arch(d).core]
    trust = {d.id: trust_score(scn, d) for d in iot}
    blocks = {d.id: violations(scn, d) for d in iot}
    flows = {d.id: required_flows(scn, d) for d in scn.devices}
    profiles = {i: FlowProfile.of(f) for i, f in flows.items()}
    channels = {d.id: _channel(scn, d, flows[d.id]) for d in iot}
    asg = assign(scn, {i: t.Z for i, t in trust.items()}, profiles, blocks)
    weak = {i for i, t in trust.items() if t.Z < gate or blocks[i]}
    weak_by_zone = _weak_by_zone(scn, asg, weak)

    devices: dict[str, DeviceResult] = {}
    exceptions: list[FlowEntry] = []
    rejected: list[FlowEntry] = []
    data_out: list[DataOut] = []
    for d in scn.devices:
        a = scn.arch(d)
        K = consequence(scn, a)
        zone = asg[d.id].zone
        policy = rub.zones.get(zone)
        if policy is not None and not policy.iot:
            policy = None
        neighbours = [i for i in weak_by_zone.get(zone, []) if i != d.id]
        ch = channels.get(d.id)
        sensitive = tuple(rub.data_categories[k].label for k in ch[1]) if ch else ()
        weak_enc = ch[3] if ch and ch[4] else None
        decisions = tuple(
            decide(f, zone, policy, weak=d.id in weak, weak_neighbours=neighbours,
                   sensitive=sensitive if f is (ch[0] if ch else None) else (), weak_enc=weak_enc)
            for f in flows[d.id]
        ) if not a.core else ()
        t = trust.get(d.id)
        devices[d.id] = DeviceResult(
            device=d, arch=a, trust=t, K=K, weak=d.id in weak,
            valuable=not a.core and K >= target,
            assignment=asg[d.id], profile=profiles[d.id], decisions=decisions, blocked=blocks.get(d.id, ()),
        )
        for x in decisions:
            if x.status in (EXCEPTION, REJECTED):
                entry = FlowEntry(d.id, x.flow, zone, exception_direction(x.flow, zone), x.rule, x.reason)
                (exceptions if x.status == EXCEPTION else rejected).append(entry)
        if ch:
            data_out.append(DataOut(d.id, zone, ch[0], ch[1], ch[2], ch[3], ch[4]))

    zones = {i: r.zone for i, r in devices.items()}
    valuable = {i for i, r in devices.items() if r.valuable}
    nas_users = {i for i, r in devices.items() if any(f.type == "nas" for f in r.exceptions)}
    paths = attack_paths(scn, zones, weak, valuable, nas_users)
    flat = attack_paths(scn, zones, weak, valuable, set(), flat=True)   # płaska sieć: Rdzeń w tej samej sieci
    an = Analysis(
        scenario=scn, devices=devices, exceptions=exceptions, rejected=rejected, data_out=data_out,
        paths=paths, flat_paths=flat, recommendations=[], warnings=list(scn.warnings),
    )
    an.recommendations = _recommendations(an, weak_by_zone)
    return an


def _data(scn: Scenario, keys: tuple[str, ...]) -> list[dict[str, Any]]:
    cats = scn.rubric.data_categories
    return [{"key": k, "label": cats[k].label, "sensitive": cats[k].sensitive} for k in keys]


def explain(an: Analysis, device_id: str) -> dict[str, Any]:
    """Uzasadnienie oceny, strefy i przepływów urządzenia (dane dla raportu i GUI)."""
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
                "weak_with_core_reach": list(an.paths.core_reach) if d.id == nas else [],
                "rejected_to_core": [e.device for e in an.rejected if e.flow.type == "nas"] if d.id == nas else []}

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
            "violates": c.levels[cs.effective].violates,
            "attribute_note": None if tested else a.attributes[cs.criterion].note,
        })
    flows = [{
        "type": x.flow.type, "label": x.flow.label, "port": x.flow.port,
        "status": x.status, "rule": x.rule, "rule_label": FLOW_RULES[x.rule], "reason": x.reason,
        "data": _data(scn, x.flow.data),
    } for x in r.decisions]
    out = next((x for x in an.data_out if x.device == d.id), None)
    return {
        **base,
        "core": False,
        "zigbee": r.zigbee,
        "profile": {"internet": r.profile.internet, "from_core": r.profile.from_core,
                    "to_core": r.profile.to_core, "code": r.profile.code},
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
        "intended": asg.intended,
        "blocked": [v.text(scn) for v in r.blocked],
        "blocked_rule": list(asg.blocked),
        "flows": flows,
        "sensitive_out": None if out is None else {
            "data": _data(scn, out.categories), "enc": out.enc_label, "weak_channel": out.weak_channel,
        },
        "attackers": an.paths.attackers_of(d.id),
        "attackers_flat": len(an.flat_paths.attackers_of(d.id)),
        "targets": an.paths.targets_of(d.id),
        "core_reach": d.id in an.paths.core_reach,
        "core_reach_flat": d.id in an.flat_paths.core_reach,
    }


__all__ = ["Analysis", "DataOut", "DeviceResult", "FlowEntry", "analyze", "explain", "CORE"]
