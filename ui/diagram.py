"""Schemat sieci domu w języku DOT (Graphviz) – rysowany z wyniku silnika, bez własnej logiki modelu.

Elementy schematu:
  - Internet (chmura producentów, serwery aktualizacji) i router (punkt egzekwowania polityki stref),
  - strefy jako ramki w kolorze strefy (kod i nazwa strefy zawsze podane tekstem), w nich urządzenia;
    urządzenia Zigbee w osobnej ramce „sieć Zigbee” w strefie huba (bez adresu IP),
  - przepływy danych jako strzałki: kolor i styl linii = status decyzji silnika (reguły F1–F7),
  - ścieżki ataku (słabe urządzenie → cenny cel, → Rdzeń) jako czerwone linie przerywane.
Tryb „płaska sieć” pokazuje punkt odniesienia: wszystkie urządzenia w jednej sieci i ścieżki ataku bez segmentacji.

Moduł nie zależy od Streamlit – `network_dot` zwraca tekst DOT (testy: tests/test_ui.py).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from engine import Analysis
from engine.flows import ALLOWED, CONDITIONAL, EXCEPTION, RADIO, REJECTED
from engine.fmt import f2, num
from engine.results import DeviceResult
from engine.rules import CORE, NO_HUB, hub_id, nas_id

# Paleta stref – kategorialna (sprawdzona walidatorem palety: rozróżnialność przy zaburzeniach widzenia barw);
# kontrast z tłem < 3:1, więc kod i nazwa strefy są zawsze podane tekstem.
ZONE_COLORS = {"C": "#4a4a55", "S1": "#257de0", "S2": "#f47230", "S3": "#00b894", "X": "#9c9c9c"}
ZONE_TINTS = {"C": "#ededf0", "S1": "#e6f0fc", "S2": "#fdeee6", "S3": "#e0f6f1", "X": "#f2f2f2"}
FALLBACK_COLOR, FALLBACK_TINT = "#9c9c9c", "#f2f2f2"

# Status przepływu → (kolor, styl linii, grubość). Styl linii jest drugim kodowaniem obok koloru.
FLOW_STYLES: dict[str, tuple[str, str, float]] = {
    ALLOWED: ("#6b7280", "solid", 1.2),
    CONDITIONAL: ("#b7791f", "dashed", 1.8),
    EXCEPTION: ("#7c3aed", "bold", 2.2),
    REJECTED: ("#c62828", "dashed", 1.8),
    RADIO: ("#9c9c9c", "dotted", 1.2),
}
ATTACK_COLOR = "#c62828"
STATUS_ORDER = (REJECTED, CONDITIONAL, EXCEPTION, ALLOWED, RADIO)   # najgorszy pierwszy (agregacja przepływów)

FLOW_TYPES = {
    "cloud": "chmura producenta",
    "upd": "aktualizacje",
    "cli": "ruch z Rdzenia (sterowanie, VPN, casting)",
    "nas": "do NAS w Rdzeniu",
}


@dataclass(frozen=True)
class DiagramOptions:
    flow_types: frozenset[str] = frozenset({"cloud", "cli", "nas"})
    attacks: bool = True
    flat: bool = False                      # płaska sieć (punkt odniesienia): bez stref i decyzji przepływów,
                                            # tylko ścieżki ataku
    focus: str | None = None                # pokaż tylko przepływy i ścieżki ataku tego urządzenia
    details: bool = True                    # Z, K i archetyp w etykiecie urządzenia
    columns: int | None = None              # liczba kolumn urządzeń w ramce strefy (None – automatycznie)


@dataclass
class Diagram:
    """Wynik budowy schematu: tekst DOT i liczniki narysowanych elementów (do podpisu i testów)."""

    dot: str
    flows: dict[str, int] = field(default_factory=dict)     # status → liczba narysowanych strzałek
    attacks: int = 0


def _q(s: str) -> str:
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'


def _attrs(**kw: object) -> str:
    items = []
    for k, v in kw.items():
        if v is None:
            continue
        if isinstance(v, bool):
            v = "true" if v else "false"
        items.append(f"{k}={_q(str(v)) if isinstance(v, str) else v}")
    return "[" + ", ".join(items) + "]"


def _nid(device_id: str) -> str:
    return _q("d_" + device_id)


def _device_label(an: Analysis, r: DeviceResult, details: bool, flat: bool = False) -> str:
    lines = [r.device.label]
    if details:
        lines.append(r.arch.name)
    if not r.core:
        marks = []
        if r.blocked:
            marks.append("⛔ blokada")
        elif r.weak:
            marks.append("⚠ słabe")
        if r.valuable:
            marks.append("★ cenny cel")
        if details:
            z = f"Z {f2(r.Z)}" if r.Z is not None else ""
            lines.append(f"{z} · K {num(r.K)}" + ("" if flat else f" · {r.assignment.rule}"))
        if marks:
            lines.append(" ".join(marks))
    return "\n".join(lines)


def _device_tooltip(an: Analysis, r: DeviceResult) -> str:
    room = an.scenario.rooms.get(r.device.room, r.device.room)
    return f"{r.device.label} ({room}) – {r.zone} {r.assignment.rule}: {r.assignment.reason}"


def _node(an: Analysis, r: DeviceResult, opts: DiagramOptions, zone_color: str) -> str:
    fill = "#ffffff"
    if not r.core and (r.weak or r.blocked):
        fill = "#fdecec"
    pen = 3.0 if opts.focus == r.id else (1.6 if not r.core else 1.2)
    color = "#111827" if opts.focus == r.id else zone_color
    shape = "cylinder" if r.id == nas_id(an.scenario) else "box"
    return f"{_nid(r.id)} " + _attrs(
        label=_device_label(an, r, opts.details, opts.flat), tooltip=_device_tooltip(an, r), shape=shape,
        fillcolor=fill, color=color, penwidth=pen,
    )


def _grid(ids: list[str], columns: int | None) -> list[str]:
    """Niewidoczne krawędzie układające urządzenia ramki w siatkę (kolumny × wiersze)."""
    if len(ids) < 2:
        return []
    cols = columns or (1 if len(ids) <= 2 else 2 if len(ids) <= 6 else 3)
    rows = math.ceil(len(ids) / cols)
    out = []
    for i, a in enumerate(ids):
        j = i + cols
        if j < len(ids):
            out.append(f"{_nid(a)} -> {_nid(ids[j])} [style=invis, weight=4]")
    if rows == 1 and cols > 1:
        out.append("{rank=same; " + "; ".join(_nid(i) for i in ids) + "}")
    else:
        for r0 in range(rows):
            row = ids[r0 * cols:(r0 + 1) * cols]
            if len(row) > 1:
                out.append("{rank=same; " + "; ".join(_nid(i) for i in row) + "}")
    return out


def _worst(statuses: list[str]) -> str:
    return min(statuses, key=STATUS_ORDER.index)


def network_dot(an: Analysis, opts: DiagramOptions = DiagramOptions()) -> Diagram:
    scn = an.scenario
    rub = scn.rubric
    devices = an.devices
    hub = hub_id(scn)
    nas = nas_id(scn)
    core_ids = [i for i, r in devices.items() if r.core]
    counts: dict[str, int] = {}

    L = [
        "digraph siec {",
        '  graph [rankdir=TB, compound=true, newrank=true, fontname="Helvetica", fontsize=12, nodesep=0.25, '
        'ranksep=0.55, bgcolor="transparent", pad=0.2];',
        '  node [shape=box, style="rounded,filled", fontname="Helvetica", fontsize=10, margin="0.12,0.06"];',
        '  edge [fontname="Helvetica", fontsize=9, arrowsize=0.7];',
        "  internet " + _attrs(label="Internet\nchmury producentów", shape="ellipse", style="filled",
                               fillcolor="#f3f4f6", color="#6b7280", tooltip="Internet: chmury producentów (tcp/443)"),
        "  updates " + _attrs(label="Serwery\naktualizacji", shape="ellipse", style="filled", fillcolor="#f3f4f6",
                              color="#6b7280", tooltip="Serwery aktualizacji producentów (allowlista)"),
        "  router " + _attrs(
            label="Router / zapora\npunkt egzekwowania polityki stref" if not opts.flat else "Router\n(bez segmentacji)",
            shape="box", style="filled,bold", fillcolor="#111827", fontcolor="#ffffff", color="#111827",
            tooltip="Każdy ruch między strefami i do internetu przechodzi przez router (VLAN, reguły zapory)",
        ),
        "  {rank=same; internet; updates}",
        '  internet -> router [dir=none, penwidth=3, color="#9ca3af"]',
        '  updates -> router [dir=none, penwidth=3, color="#9ca3af"]',
    ]

    # --- ramki stref ------------------------------------------------------
    if opts.flat:
        groups = [("F", "Płaska sieć – wszystkie urządzenia w jednej sieci", list(devices))]
    else:
        order = [CORE, *an.zones, *(z for z in ("X",) if an.members(z))]
        groups = []
        for z in order:
            ids = [r.id for r in an.members(z)]
            if not ids and z != CORE:
                groups.append((z, f"{an.zone_label(z)} – pusta", []))
                continue
            policy = rub.zones.get(z)
            vlan = f" · VLAN {policy.vlan}" if policy and policy.vlan is not None else ""
            name = an.zone_label(z)
            title = f"{z} · {name.split(' · ', 1)[-1]}{vlan}" if z in rub.zones else f"{z} · {name}"
            groups.append((z, title, ids))

    anchors: list[str] = []
    cluster_anchor: dict[str, str] = {}          # ramka → węzeł zaczepienia krawędzi zbiorczych (lhead)
    zb_clusters: list[tuple[str, str]] = []      # (ramka Zigbee, pierwsze urządzenie) – cel krawędzi radiowej huba
    for z, title, ids in groups:
        color = ZONE_COLORS.get(z, FALLBACK_COLOR)
        tint = ZONE_TINTS.get(z, FALLBACK_TINT)
        policy = rub.zones.get(z)
        tip = policy.description if policy else title
        L.append(f"  subgraph {_q('cluster_' + z)} {{")
        L.append(f"    graph {_attrs(label=title, style='rounded,filled', color=color, fillcolor=tint, penwidth=2.5, fontsize=13, labeljust='l', tooltip=tip)};")
        if not ids:
            L.append(f"    {_q('empty_' + z)} " + _attrs(label="brak urządzeń", shape="plaintext", style="", fontcolor="#6b7280"))
        ip_ids = [i for i in ids if not devices[i].zigbee]
        zb_ids = [i for i in ids if devices[i].zigbee]
        for i in ip_ids:
            L.append("    " + _node(an, devices[i], opts, color))
        L += ["    " + s for s in _grid(ip_ids, opts.columns)]
        if zb_ids and z != NO_HUB:
            zb_clusters.append(("cluster_zb_" + z, zb_ids[0]))
        if zb_ids:
            label = "sieć Zigbee huba (radio, bez IP)" if z != NO_HUB else "Zigbee bez huba (izolowane radiowo)"
            L.append(f"    subgraph {_q('cluster_zb_' + z)} {{")
            L.append(f"      graph {_attrs(label=label, style='rounded,dashed', color='#9ca3af', fillcolor='#ffffff', fontsize=10, penwidth=1.2)};")
            for i in zb_ids:
                L.append("      " + _node(an, devices[i], opts, color))
            L += ["      " + s for s in _grid(zb_ids, opts.columns)]
            L.append("    }")
        L.append("  }")
        ip_first = [i for i in ids if not devices[i].zigbee] or ids
        anchor = _nid(ip_first[0]) if ids else _q("empty_" + z)
        anchors.append(anchor)
        cluster_anchor[z] = anchor
        L.append(f"  router -> {anchor} " + _attrs(dir="none", penwidth=3, color="#9ca3af", lhead="cluster_" + z,
                                                   weight=2, minlen=1))

    # Strefy w stałej kolejności od lewej: Rdzeń, S1, S2, S3, brak huba (pierwszy wiersz każdej ramki w jednym rzędzie).
    if len(anchors) > 1:
        L.append("  {rank=same; " + "; ".join(anchors) + "}")
        L.append("  " + " -> ".join(anchors) + " [style=invis]")

    if hub:
        color, style, pw = FLOW_STYLES[RADIO]
        for cluster, first in zb_clusters:
            n = sum(1 for r in devices.values() if r.zigbee and r.zone != NO_HUB)
            L.append(f"  {_nid(hub)} -> {_nid(first)} " + _attrs(
                lhead=cluster, color=color, style=style, penwidth=pw + 0.6, label="radio Zigbee (F1)",
                fontcolor="#6b7280", tooltip=f"Hub łączy się radiowo z {n} urządzeniami Zigbee (F1) – poza siecią IP"))

    # --- przepływy --------------------------------------------------------
    def show(device_id: str) -> bool:
        return opts.focus is None or opts.focus == device_id

    core_src = next((i for i in core_ids if i != nas), core_ids[0] if core_ids else None)
    # Przepływy do internetu (chmura, aktualizacje) bez wybranego urządzenia rysujemy zbiorczo: jedna strzałka
    # na strefę i typ (licznik, najgorszy status) – pojedyncze strzałki z każdego urządzenia zaciemniają schemat.
    uplinks: dict[tuple[str, str], list[tuple[DeviceResult, list]]] = {}
    for r in devices.values():
        if r.core:
            continue
        by_type: dict[str, list] = {}
        for x in r.decisions:
            by_type.setdefault(x.flow.type, []).append(x)
        for ftype, xs in by_type.items():
            if ftype == "radio":       # rysowane zbiorczo: hub → ramka sieci Zigbee
                continue
            if opts.flat or ftype not in opts.flow_types or not show(r.id):   # płaska sieć: wszystko dozwolone
                continue
            st = _worst([x.status for x in xs])
            counts[st] = counts.get(st, 0) + 1
            if ftype in ("cloud", "upd") and opts.focus is None:
                uplinks.setdefault(("F" if opts.flat else r.zone, ftype), []).append((r, xs))
                continue
            color, style, pw = FLOW_STYLES[st]
            labels = "; ".join(f"{x.flow.label} – {x.rule} {x.status}: {x.reason}" for x in xs)
            short = None
            if st in (EXCEPTION, REJECTED, CONDITIONAL) or opts.focus:
                short = f"{'/'.join(sorted({x.rule for x in xs}))} {st}"
            common = dict(color=color, fontcolor=color, style=style, penwidth=pw, constraint=False,
                          tooltip=f"{r.device.label} – {labels}", xlabel=short)
            if ftype in ("cloud", "upd"):
                L.append(f"  {'internet' if ftype == 'cloud' else 'updates'} -> {_nid(r.id)} " + _attrs(
                    dir="back", **common))
            elif ftype == "nas" and nas:
                if st == REJECTED:
                    common["arrowhead"] = "tee"
                L.append(f"  {_nid(r.id)} -> {_nid(nas)} " + _attrs(**common))
            elif ftype == "cli" and core_src:
                L.append(f"  {_nid(core_src)} -> {_nid(r.id)} " + _attrs(
                    ltail=None if opts.flat else "cluster_" + CORE, **common))

    for (z, ftype), items in uplinks.items():
        statuses = [_worst([x.status for x in xs]) for _, xs in items]
        st = _worst(statuses)
        color, style, pw = FLOW_STYLES[st]
        name = "chmura" if ftype == "cloud" else "aktualizacje"
        special = sorted({f"{x.rule} {x.status}" for _, xs in items for x in xs if x.status != ALLOWED})
        label = f"{name} ×{len(items)}" + "".join(f"\n{t}" for t in special)
        tip = "; ".join(f"{r.device.label}: " + ", ".join(f"{x.rule} {x.status}" for x in xs) for r, xs in items)
        L.append(f"  {'internet' if ftype == 'cloud' else 'updates'} -> {cluster_anchor[z]} " + _attrs(
            dir="back", lhead="cluster_" + z, color=color, fontcolor=color, style=style,
            penwidth=pw + min(len(items), 6) * 0.35, label=label, tooltip=f"{name} ze strefy {z} – {tip}", constraint=False))

    # --- ścieżki ataku ----------------------------------------------------
    attacks = 0
    if opts.attacks:
        paths = an.flat_paths if opts.flat else an.paths
        for a, t in paths.pairs:
            if not (show(a) or show(t)):
                continue
            attacks += 1
            L.append(f"  {_nid(a)} -> {_nid(t)} " + _attrs(
                color=ATTACK_COLOR, style="dashed", penwidth=1.4, arrowhead="vee", constraint=False,
                tooltip=f"Ścieżka ataku: słabe „{devices[a].device.label}” → cenny cel „{devices[t].device.label}”"))
        core_target = nas or (core_ids[0] if core_ids else None)   # bez NAS: dowolny zasób Rdzenia (ramka C)
        for a in paths.core_reach if core_target else ():
            if not show(a):
                continue
            attacks += 1
            L.append(f"  {_nid(a)} -> {_nid(core_target)} " + _attrs(
                color=ATTACK_COLOR, style="dashed", penwidth=2.4, arrowhead="vee", constraint=False,
                lhead=None if (nas or opts.flat) else "cluster_" + CORE,
                tooltip=f"Ścieżka ataku: słabe „{devices[a].device.label}” → Rdzeń" + (" (NAS)" if nas else "")))

    L.append("}")
    return Diagram(dot="\n".join(L), flows=counts, attacks=attacks)


def legend_html() -> str:
    """Legenda schematu (HTML): strefy, statusy przepływów, oznaczenia urządzeń."""

    def line(color: str, style: str, width: float) -> str:
        dash = {"dashed": "6,4", "dotted": "2,3"}.get(style, "")
        w = width + (1 if style == "bold" else 0)
        return (f'<svg width="34" height="10" style="vertical-align:middle"><line x1="1" y1="5" x2="33" y2="5" '
                f'stroke="{color}" stroke-width="{w}" stroke-dasharray="{dash}"/></svg>')

    names = {ALLOWED: "dozwolony (F6)", CONDITIONAL: "warunkowy – dane wrażliwe, słabe szyfrowanie (F5)",
             EXCEPTION: "wyjątek tylko dla urządzenia (F4, F7)", REJECTED: "odrzucony – utrata funkcji (F2, F3)",
             RADIO: "radio Zigbee do huba (F1)"}
    flows = "".join(f'<span style="margin-right:16px;white-space:nowrap">{line(*FLOW_STYLES[s])} {names[s]}</span>'
                    for s in (ALLOWED, CONDITIONAL, EXCEPTION, REJECTED, RADIO))
    attack = (f'<span style="white-space:nowrap">{line(ATTACK_COLOR, "dashed", 1.6)} ścieżka ataku '
              f'(słabe → cenny cel / Rdzeń)</span>')
    marks = ("<b>⚠ słabe</b> – Z &lt; próg; <b>⛔ blokada</b> – niespełnione wymaganie obowiązkowe EN 303 645; "
             "<b>★ cenny cel</b> – K ≥ próg; jasnoczerwone tło = prawdopodobny punkt wejścia atakującego.")
    return (f'<div style="font-size:0.85rem;line-height:1.9">'
            f'<div><b>Przepływy:</b> {flows}{attack}</div><div>{marks}</div></div>')


__all__ = ["ATTACK_COLOR", "Diagram", "DiagramOptions", "FLOW_STYLES", "FLOW_TYPES", "ZONE_COLORS", "legend_html",
           "network_dot"]
