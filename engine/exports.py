"""Eksporty wyniku: Markdown, CSV, szkic reguł nftables, JSON.

Markdown (część podstawowa), CSV i nftables mają format przejęty z prototypu (formatowanie liczb: engine/fmt.py).
"""

from __future__ import annotations

import json
import re
from typing import Any

from .evaluate import CORE
from .fmt import f0, f1, f2, num
from .results import Analysis
from .scoring import confidence_label


def _cell(s: str) -> str:
    return str(s).replace("|", "/")


def to_markdown(an: Analysis, extended: bool = True) -> str:
    scn, p, e, K = an.scenario, an.problem, an.evaluation, an.kpis
    rows = []
    for d in an.sorted_iot():
        m, r = p.metrics[d.id], e.per[d.id]
        rows.append(
            f"| {_cell(d.label)} | {scn.rooms[d.room]} | {_cell(scn.arch(d).name)} | {f1(m.Z)} | {num(m.K)} | "
            f"{f2(m.E)} | {f1(m.R)} | {f2(r.I)} | {f1(r.r)} | {e.zone_of[d.id]}{' (hub)' if m.zigbee else ''} | "
            f"{confidence_label(m.confidence)} |"
        )
    ex = [f"- {_cell(scn.device(x.device).label)}: {_cell(x.flow.label)} ({x.direction}, {x.flow.port})"
          for x in an.exceptions]
    zones = [
        f"- **{an.zone_label(z)}**: "
        + (", ".join(d.label for d in scn.devices if e.zone_of[d.id] == z) or "pusta")
        for z in (CORE, *p.zones)
    ]
    lines = [
        "# Segmentacja domu IoT – raport", "",
        f"Parametry: λ = {f1(scn.settings.lam)}, sieci IoT na routerze: {scn.settings.iot_networks}, "
        f"próg Z dla S1: {num(scn.rubric.s1_gate.value)}.", "",
        "## Wynik", "",
        f"- Ryzyko łączne: płaska sieć {f1(K.flat_risk)}, po segmentacji {f1(K.risk)} (−{f0(K.reduction_pct)}%).",
        f"- Wyjątki przepływów: {K.exceptions}.",
        f"- Średni promień rażenia: {f1(K.blast_flat)} → {f1(K.blast)} urządzeń.",
        f"- Urządzenia IoT z drogą do Rdzenia: {K.core_reach_flat} → {K.core_reach}.", "",
        "## Urządzenia", "",
        "| Urządzenie | Pomieszczenie | Archetyp | Z | K | E | R | I | R efekt. | Strefa | Pewność |",
        "|---|---|---|---:|---:|---:|---:|---:|---:|---|---|",
        *rows, "",
        "## Strefy", "", *zones, "",
        "## Wyjątki przepływów", "", *(ex or ["Brak."]), "",
        "## Założenia", "",
        "Wartości archetypów są hipotezami; wzory, wagi i źródła opisuje rubryka projektu.",
    ]
    if extended:
        lines += _markdown_extension(an)
    return "\n".join(lines)


def _markdown_extension(an: Analysis) -> list[str]:
    scn, sol = an.scenario, an.solution
    out = ["", "## Metoda przydziału", ""]
    out.append(
        f"- Metoda: {sol.method}; kombinacji stref: {sol.combinations}; J = {f2(sol.evaluation.J)} "
        f"(heurystyka: {f2(sol.heuristic_J)})."
    )
    v = an.verification
    if v is not None:
        if v.skipped:
            out.append(f"- Weryfikacja pełnym przeszukaniem pominięta: {v.combinations} kombinacji.")
        elif v.is_optimal:
            tie = f" Remis przy innym przydziale: {', '.join(v.differing)}." if v.differing else ""
            out.append(f"- Weryfikacja: przydział optymalny (sprawdzono {v.combinations} kombinacji).{tie}")
        else:
            out.append(
                f"- Weryfikacja: optimum J = {f2(v.optimum_J or 0)}, różnica {f2(v.gap or 0)}; "
                f"inaczej przydzielone: {', '.join(v.differing)}."
            )
    if an.sensitivity:
        out += ["", "## Wrażliwość przydziału na Z ± 1", ""]
        out += [f"- {scn.device(i).label}: {s}" for i, s in an.sensitivity.items()]
    assumptions = _assumption_summary(an)
    if assumptions:
        out += ["", "## Wartości oznaczone jako ZAŁOŻENIE", "", *assumptions]
    if an.warnings:
        out += ["", "## Ostrzeżenia", "", *(f"- {w}" for w in an.warnings)]
    return out


def _assumption_summary(an: Analysis) -> list[str]:
    rub = an.scenario.rubric
    m = rub.model
    items = []
    if any(c.weight.is_assumption for c in rub.criteria.values()):
        items.append("- wagi kryteriów osi Z")
    if any(lv.source.upper().startswith("ZAŁOŻENIE") for c in rub.criteria.values() for lv in c.levels.values()):
        items.append("- wartości punktowe skal kryteriów")
    if any(c.source.upper().startswith("ZAŁOŻENIE") for c in rub.capabilities.values()):
        items.append("- punkty funkcji urządzeń (oś K)")
    if rub.s1_gate.is_assumption:
        items.append(f"- próg Z dla S1 ({num(rub.s1_gate.value)})")
    coef = [("risk_base", m.risk_base), ("risk_k_slope", m.risk_k_slope), ("impact_k_divisor", m.impact_k_divisor),
            ("impact_cap", m.impact_cap), ("impact_core_bonus", m.impact_core_bonus)]
    names = [f"{n} = {num(s.value)}" for n, s in coef if s.is_assumption]
    names += [f"E({k}) = {num(s.value)}" for k, s in m.exposure.items() if s.is_assumption]
    if names:
        items.append("- współczynniki modelu: " + ", ".join(names))
    return items


def to_csv(an: Analysis) -> str:
    scn, p, e = an.scenario, an.problem, an.evaluation

    def q(s: Any) -> str:
        s = str(s)
        return f'"{s.replace(chr(34), chr(34) * 2)}"' if re.search(r'[;"\n]', s) else s

    lines = ["urzadzenie;pomieszczenie;archetyp;Z;K;E;R;I;R_efekt;strefa;wyjatki;pewnosc"]
    for d in an.sorted_iot():
        m, r = p.metrics[d.id], e.per[d.id]
        lines.append(";".join(q(x) for x in [
            d.label, scn.rooms[d.room], scn.arch(d).name, f1(m.Z), num(m.K), f2(m.E), f1(m.R), f2(r.I),
            f1(r.r), e.zone_of[d.id], len(r.exceptions), confidence_label(m.confidence),
        ]))
    return "\n".join(lines)


def to_nftables(an: Analysis) -> str:
    """Szkic reguł nftables wygenerowany z modelu – do przeglądu, nie był testowany na routerze."""
    scn, p = an.scenario, an.problem
    zones = scn.rubric.zones
    zs = p.zones

    def v(z: str) -> str:
        return f'"vlan{zones[z].vlan}"'

    def sn(i: str) -> str:
        return "dev_" + re.sub(r"[^\w]", "_", i, flags=re.ASCII)

    def cm(s: str) -> str:
        return re.sub(r'["\\]', "", s)

    ex = an.exceptions
    devs: list[str] = []
    for x in ex:
        if x.device not in devs:
            devs.append(x.device)
    nas = p.nas
    if nas and any(x.flow.type == "nas" for x in ex) and nas not in devs:
        devs.append(nas)
    L = [
        "# Strefy: " + ", ".join(f"{z}=vlan{zones[z].vlan}" for z in (CORE, *zs)),
        "table inet dom {",
        "  set cloud_allow { type ipv4_addr; flags interval; }   # chmury producentów",
        "  set update_allow { type ipv4_addr; flags interval; }  # serwery aktualizacji",
    ]
    L += [f"  set {sn(i)} {{ type ipv4_addr; }}" for i in devs]
    L += ["  chain forward {", "    type filter hook forward priority 0; policy drop;",
          "    ct state established,related accept", "    # wyjątki"]
    for x in ex:
        dev = sn(x.device)
        c = f'comment "{cm(scn.device(x.device).label + ": " + x.flow.label)}"'
        if x.flow.type == "cli":
            L.append(f"    iifname {v(CORE)} oifname {v(x.zone)} ip daddr @{dev} accept {c}")
        elif x.flow.type == "nas":
            L.append(f"    iifname {v(x.zone)} ip saddr @{dev} ip daddr @{sn(nas or 'nas')} tcp dport 445 accept {c}")
        else:
            target = "update_allow" if x.flow.type == "upd" else "cloud_allow"
            L.append(f'    iifname {v(x.zone)} oifname "wan" ip saddr @{dev} ip daddr @{target} accept {c}')
    L.append("    # polityka stref")
    for z in zs:
        if not zones[z].allows.get("cli"):
            L.append(f"    iifname {v(CORE)} oifname {v(z)} drop")
    L.append(f"    iifname {v(CORE)} accept")
    for z in zs:
        if zones[z].allows.get("cloud"):
            L.append(f'    iifname {v(z)} oifname "wan" ip daddr @cloud_allow accept')
        if zones[z].allows.get("upd"):
            L.append(f'    iifname {v(z)} oifname "wan" ip daddr @update_allow accept')
    L += ["  }", "}", "# mDNS między VLAN-ami wymaga reflektora (np. avahi) tylko dla przepływów „casting/wykrywanie”."]
    return "\n".join(L)


def to_dict(an: Analysis) -> dict[str, Any]:
    """Pełny wynik w postaci struktury danych (do GUI, porównań wariantów, dokumentacji)."""
    scn, p, e, fl, K = an.scenario, an.problem, an.evaluation, an.flat, an.kpis
    devices = []
    for d in scn.devices:
        m = p.metrics[d.id]
        item: dict[str, Any] = {
            "id": d.id, "archetype": d.archetype, "room": d.room, "zone": e.zone_of[d.id],
            "core": m.core, "zigbee": m.zigbee,
            "Z": m.Z, "K": m.K, "E": m.E, "R": m.R, "confidence": m.confidence,
            "flows": [{"type": f.type, "label": f.label, "port": f.port} for f in p.flows[d.id]],
        }
        if d.id in e.per:
            r, rf = e.per[d.id], fl.per[d.id]
            item.update({
                "I": r.I, "r": r.r, "reachable": sorted(e.reach(d.id), key=p.order.index), "core_reach": r.core_reach,
                "exceptions": [f.label for f in r.exceptions],
                "candidates": list(p.candidates.get(p.hub if m.zigbee else d.id, ())),
                "flat": {"I": rf.I, "r": rf.r, "n": rf.n, "core_reach": rf.core_reach},
            })
            if an.sensitivity and d.id in an.sensitivity:
                item["sensitivity"] = an.sensitivity[d.id]
        devices.append(item)
    out: dict[str, Any] = {
        "scenario": scn.name,
        "settings": {"lambda": scn.settings.lam, "iot_networks": scn.settings.iot_networks},
        "options": dict(scn.rubric.model.options.__dict__),
        "method": an.solution.method,
        "combinations": an.solution.combinations,
        "heuristic_J": an.solution.heuristic_J,
        "assignment": dict(an.assignment),
        "kpis": dict(K.__dict__),
        "exceptions": [
            {"device": x.device, "flow": x.flow.label, "type": x.flow.type, "zone": x.zone,
             "direction": x.direction, "port": x.flow.port}
            for x in an.exceptions
        ],
        "devices": devices,
        "warnings": list(an.warnings),
    }
    if an.verification is not None:
        v = an.verification
        out["verification"] = {"combinations": v.combinations, "skipped": v.skipped, "optimum_J": v.optimum_J,
                               "solution_J": v.solution_J, "differing": list(v.differing)}
    return out


def to_json(an: Analysis) -> str:
    return json.dumps(to_dict(an), ensure_ascii=False, indent=1)
