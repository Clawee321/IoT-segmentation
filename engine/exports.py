"""Eksporty wyniku: raport Markdown, JSON i szkic reguł nftables."""

from __future__ import annotations

import json
import re
from typing import Any

from .fmt import f0, f2, num
from .flows import FLOW_RULES
from .results import CORE, Analysis
from .rules import RULES, nas_id


def _cell(s: str) -> str:
    return str(s).replace("|", "/")


def _pct(before: int, after: int) -> str:
    return f" (−{f0(100 * (1 - after / before))}%)" if before and after < before else ""


def to_markdown(an: Analysis) -> str:
    scn, rub = an.scenario, an.scenario.rubric
    S = an.summary()
    rows = []
    for r in an.iot():
        a = r.assignment
        flag = " ⚠ blisko progu" if a.near_gate else ""
        z = f2(r.Z or 0) + (f" → {f2(a.z_used)}" if a.weakest and a.z_used is not None else "")
        rows.append(
            f"| {_cell(r.device.label)} | {scn.rooms[r.device.room]} | {_cell(r.arch.name)} | {z} | "
            f"{num(r.K)} | {r.profile.code} | {r.zone} | {a.rule} | {_cell(a.reason)}{flag} |"
        )
    zones = [
        f"- **{an.zone_label(z)}**: " + (", ".join(r.device.label for r in an.members(z)) or "pusta")
        for z in (CORE, *an.zones)
    ]
    if an.members("X"):
        zones.append("- **brak huba**: " + ", ".join(r.device.label for r in an.members("X")))
    by_target: dict[str, list[str]] = {}
    for a, t in an.paths.pairs:
        by_target.setdefault(t, []).append(scn.device(a).label)
    paths = [f"- {scn.device(t).label} ({an.devices[t].zone}) ← {', '.join(src)}" for t, src in by_target.items()]
    if an.paths.core_reach:
        paths.append("- **Rdzeń** ← " + ", ".join(scn.device(i).label for i in an.paths.core_reach))
    ex = [f"- {_cell(scn.device(x.device).label)}: {_cell(x.flow.label)} ({x.direction}, {x.flow.port}) – {x.rule}"
          for x in an.exceptions]
    rej = [f"- {_cell(scn.device(x.device).label)}: {_cell(x.flow.label)} ({x.direction}) – {x.rule}: {_cell(x.reason)}"
           for x in an.rejected]
    cats = rub.data_categories
    out = [
        f"| {_cell(scn.device(x.device).label)} | {x.zone} | {', '.join(cats[k].label for k in x.categories)} | "
        f"{x.enc_label or '–'}{' ⚠' if x.weak_channel else ''} |"
        for x in an.data_out
    ]
    lines = [
        f"# Segmentacja domu IoT – {scn.name}", "",
        f"Sieci IoT na routerze: {scn.settings.iot_networks} ({', '.join(an.zones)}); próg Z dla S1: "
        f"{num(rub.s1_gate.value)}; cenny cel: K ≥ {num(rub.target_threshold.value)}.", "",
        "## Efekt segmentacji", "",
        "Ścieżka ataku: słabe urządzenie IoT (Z < próg albo niespełnione wymaganie obowiązkowe) → cenny cel "
        "w tej samej strefie albo Rdzeń.", "",
        "| Miara | Płaska sieć | Po segmentacji |",
        "|---|---:|---:|",
        f"| Ścieżki słabe urządzenie → cenny cel | {S['pairs_flat']} | {S['pairs']}{_pct(S['pairs_flat'], S['pairs'])} |",
        f"| Słabe urządzenia z drogą do Rdzenia | {S['core_reach_flat']} | {S['core_reach']} |",
        f"| Wyjątki przepływów | – | {S['exceptions']} |",
        f"| Przepływy odrzucone (utrata funkcji) | – | {S['rejected']} |",
        f"| Przepływy warunkowe (dane wrażliwe, słabe szyfrowanie) | – | {S['conditional']} |",
        f"| Urządzenia z niespełnionym wymaganiem obowiązkowym | {S['blocked_devices']} | – |", "",
        "## Strefy", "", *zones, "",
        "## Urządzenia", "",
        "| Urządzenie | Pomieszczenie | Archetyp | Z | K | Przepływy | Strefa | Reguła | Uzasadnienie |",
        "|---|---|---|---:|---:|---|---|---|---|",
        *rows, "",
        "Przepływy: I – do chmury producenta, L – z Rdzenia, N – do NAS w Rdzeniu.", "",
        "Reguły przydziału: " + "; ".join(f"{k} – {v}" for k, v in RULES.items()) + ".", "",
        "## Ścieżki ataku po segmentacji", "", *(paths or ["Brak."]), "",
        "## Wyjątki przepływów", "", *(ex or ["Brak."]), "",
        "## Przepływy odrzucone (utrata funkcji)", "", *(rej or ["Brak."]), "",
        "Reguły przepływów: " + "; ".join(f"{k} – {v}" for k, v in FLOW_RULES.items()) + ".", "",
        "## Dane wrażliwe wychodzące z domu", "",
        "Przepływy do chmury producenta niosące dane wrażliwe; segmentacja ich nie blokuje – chroni je tylko "
        "szyfrowanie (kryterium „enc”; ⚠ – słabsze niż najlepszy poziom skali, przepływ warunkowy F5).", "",
        *(["| Urządzenie | Strefa | Dane | Szyfrowanie |", "|---|---|---|---|", *out] if out else ["Brak."]), "",
    ]
    if an.recommendations:
        lines += ["## Rekomendacje", "", *(f"- {r}" for r in an.recommendations), ""]
    lines += [
        "## Założenia", "",
        "Wartości archetypów są hipotezami o klasach urządzeń (proweniencja w rubryce i archetypach). "
        "Jako ZAŁOŻENIE oznaczone są: wagi i punkty skal kryteriów, punkty funkcji (K), próg S1, próg cennego celu "
        "i margines „blisko progu”.",
    ]
    if an.warnings:
        lines += ["", "## Ostrzeżenia", "", *(f"- {w}" for w in an.warnings)]
    return "\n".join(lines)


def to_nftables(an: Analysis) -> str:
    """Szkic reguł nftables wygenerowany z modelu – do przeglądu, nie był testowany na routerze.

    Reguły accept powstają tylko dla przyznanych wyjątków; przepływy odrzucone (F4) blokuje polityka „drop”.
    """
    scn = an.scenario
    zones = scn.rubric.zones
    zs = an.zones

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
    nas = nas_id(scn)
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
    L += ["  }", "}"]
    L += [f"# odrzucony ({x.rule}): {cm(scn.device(x.device).label + ': ' + x.flow.label)} – blokuje polityka drop"
          for x in an.rejected]
    L += ["# mDNS między VLAN-ami wymaga reflektora (np. avahi) tylko dla przepływów „casting/wykrywanie”."]
    return "\n".join(L)


def to_dict(an: Analysis) -> dict[str, Any]:
    """Pełny wynik w postaci struktury danych (do GUI i dokumentacji)."""
    scn = an.scenario
    devices = []
    for r in an.devices.values():
        a = r.assignment
        devices.append({
            "id": r.id, "archetype": r.device.archetype, "room": r.device.room,
            "zone": r.zone, "rule": a.rule, "reason": a.reason,
            "core": r.core, "zigbee": r.zigbee, "Z": r.Z, "Z_used": a.z_used, "weakest": a.weakest, "K": r.K,
            "weak": r.weak, "valuable": r.valuable, "near_gate": a.near_gate, "intended": a.intended,
            "blocked": [v.text(scn) for v in r.blocked],
            "profile": r.profile.code,
            "flows": [{"type": x.flow.type, "label": x.flow.label, "port": x.flow.port, "data": list(x.flow.data),
                       "status": x.status, "rule": x.rule, "reason": x.reason} for x in r.decisions],
            "exceptions": [f.label for f in r.exceptions],
            "rejected": [f.label for f in r.rejected],
        })

    def entry(x) -> dict[str, Any]:
        return {"device": x.device, "flow": x.flow.label, "type": x.flow.type, "zone": x.zone,
                "direction": x.direction, "port": x.flow.port, "rule": x.rule, "reason": x.reason}

    def paths(p) -> dict[str, Any]:
        return {"pairs": [list(x) for x in p.pairs], "core_reach": list(p.core_reach)}

    return {
        "scenario": scn.name,
        "settings": {"iot_networks": scn.settings.iot_networks},
        "zones": list(an.zones),
        "summary": an.summary(),
        "devices": devices,
        "exceptions": [entry(x) for x in an.exceptions],
        "rejected": [entry(x) for x in an.rejected],
        "data_out": [
            {"device": x.device, "zone": x.zone, "flow": x.flow.label, "data": list(x.categories),
             "enc": x.enc_label, "weak_channel": x.weak_channel}
            for x in an.data_out
        ],
        "paths": {"flat": paths(an.flat_paths), "segmented": paths(an.paths)},
        "recommendations": list(an.recommendations),
        "warnings": list(an.warnings),
    }


def to_json(an: Analysis) -> str:
    return json.dumps(to_dict(an), ensure_ascii=False, indent=1)
