"""Interfejs Streamlit frameworku segmentacji sieci smart home.

Uruchomienie: `python -m ui` (albo `streamlit run ui/streamlit_app.py`) → http://127.0.0.1:8501/
Opis: docs/frontend.md. Interfejs NIE liczy modelu – edytuje konfigurację domu (scenariusz), przekazuje ją silnikowi
przez `app.service` i wyświetla wynik (`engine.Analysis`).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:          # `streamlit run` dodaje do sys.path katalog skryptu, nie repozytorium
    sys.path.insert(0, str(ROOT))

import pandas as pd  # noqa: E402
import streamlit as st  # noqa: E402
import yaml  # noqa: E402

from app import service as svc  # noqa: E402
from engine import Analysis, SchemaError, to_json, to_markdown, to_nftables  # noqa: E402
from engine.flows import FLOW_RULES  # noqa: E402
from engine.fmt import f2, num, plural  # noqa: E402
from engine.rules import RULES  # noqa: E402
from engine.schema import REMOTE_MODES  # noqa: E402
from ui.diagram import FLOW_TYPES, ZONE_COLORS, DiagramOptions, legend_html, network_dot  # noqa: E402
from ui.tables import (  # noqa: E402
    editor_to_raw, overrides_text, POLICY_ITEMS, PROVENANCE_HINT, attack_paths_table, criteria_table, data_out_table, devices_table,
    flow_entries_table, flows_table, headline, thresholds_text, zone_order, zone_tag,
)

st.set_page_config(page_title="Segmentacja sieci smart home", page_icon="🛡️", layout="wide")

STORE = svc.ScenarioStore()
DEFAULT_SCENARIO = "dom_rodzinny"
REMOTE_LABELS = {"relay": "przez chmurę producenta", "vpn": "przez VPN domowy", "none": "brak"}


# ---------------------------------------------------------------------------
# Stan: konfiguracja domu (scenariusz w formacie pliku YAML) i jej analiza
# ---------------------------------------------------------------------------


@st.cache_resource(max_entries=64, show_spinner=False)
def _analyze(raw_json: str) -> Analysis:
    """Analiza silnikiem (deterministyczna – wynik zależy tylko od konfiguracji, więc można go zapamiętać)."""
    return svc.run_analysis(STORE.build(json.loads(raw_json)))


def _key(raw: dict[str, Any]) -> str:
    return json.dumps(raw, sort_keys=True, ensure_ascii=False)


def load_builtin(name: str) -> None:
    ss = st.session_state
    ss.scenario_id = name
    ss.raw = svc.scenario_to_raw(STORE.load(name))
    ss.rev = ss.get("rev", 0) + 1          # nowe klucze edytorów → odświeżenie tabel konfiguracji
    ss.pop("errors", None)


def set_raw(raw: dict[str, Any]) -> None:
    ss = st.session_state
    ss.raw = raw
    ss.rev = ss.get("rev", 0) + 1


def _on_scenario_change() -> None:
    load_builtin(st.session_state.scenario_select)


def _on_networks_change() -> None:
    st.session_state.raw = {**st.session_state.raw, "settings": {"iot_networks": st.session_state.networks}}


if "raw" not in st.session_state:
    names = STORE.names()
    load_builtin(DEFAULT_SCENARIO if DEFAULT_SCENARIO in names else names[0])


def current_analysis() -> tuple[Analysis | None, list[str]]:
    try:
        an = _analyze(_key(st.session_state.raw))
        st.session_state.last_good = st.session_state.raw
        return an, []
    except SchemaError as exc:
        return None, list(exc.errors)


# ---------------------------------------------------------------------------
# Elementy wspólne
# ---------------------------------------------------------------------------


def zone_header(an: Analysis, zone: str, count: int) -> None:
    color = ZONE_COLORS.get(zone, "#9c9c9c")
    st.markdown(
        f'<div style="border-left:6px solid {color};padding:2px 0 2px 10px;margin-bottom:4px">'
        f'<span style="font-weight:700;font-size:1.05rem">{zone_tag(an, zone)[2:]}</span>'
        f'<span style="color:#6b7280"> · {count} {plural(count, "urządzenie", "urządzenia", "urządzeń")}</span></div>',
        unsafe_allow_html=True,
    )


def policy_line(an: Analysis, zone: str) -> str:
    z = an.scenario.rubric.zones.get(zone)
    if z is None or not z.iot:
        return "Zasoby domowników – cel ochrony." if zone == "C" else "Bez adresu IP – nie łączy się z niczym."
    return " · ".join(("✅ " if z.allows.get(k) else "🚫 ") + t for k, t in POLICY_ITEMS)


def device_detail(an: Analysis, device_id: str) -> None:
    """Dlaczego ta strefa: reguła, ocena Z, ścieżki ataku, przepływy – wszystko z `Analysis.explain`."""
    ex = svc.explain_device(an, device_id)
    scn = an.scenario
    lab = lambda i: scn.device(i).label  # noqa: E731
    st.markdown(f"#### {ex['label']} — {ex['archetype']} ({ex['room']})")
    st.markdown(f"**{zone_tag(an, ex['zone'])}** · reguła **{ex['rule']}** ({ex['rule_label']})")
    st.info(ex["reason"], icon="🧭")
    if ex["core"]:
        if ex.get("weak_with_core_reach"):
            st.error("Słabe urządzenia z drogą do Rdzenia: " + ", ".join(map(lab, ex["weak_with_core_reach"])))
        if ex.get("rejected_to_core"):
            st.warning("Odrzucone przepływy do NAS: " + ", ".join(map(lab, ex["rejected_to_core"])))
        return

    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Ocena Z", f2(ex["Z"]), help=f"Próg słabego urządzenia: Z < {num(ex['s1_gate'])}")
    if ex["Z_used"] is not None and ex["weakest"]:
        c2.metric("Z użyte do przydziału", f2(ex["Z_used"]), help=f"Najsłabsze ogniwo huba: {lab(ex['weakest'])}")
    else:
        c2.metric("Przepływy", ex["profile"]["code"], help="I – chmura producenta, L – z Rdzenia, N – do NAS")
    c3.metric("Waga funkcji K", num(ex["K"]), help=", ".join(ex["capabilities"]))
    state = "⛔ blokada" if ex["blocked"] else ("⚠ słabe" if ex["weak"] else "w porządku")
    c4.metric("Stan", state + (" · ★ cenny" if ex["valuable"] else ""))

    if ex["blocked"]:
        st.error("Niespełnione wymagania obowiązkowe EN 303 645: " + "; ".join(ex["blocked"]))
    if ex["near_gate"]:
        st.warning("Z jest blisko progu – niewielka zmiana oceny zmieni strefę.")
    if ex["fallback"]:
        st.warning(f"Reguła R7: wskazana strefa {ex['intended']} jest niedostępna przy tej liczbie sieci IoT.")

    st.markdown("**Ocena Z – kryteria ETSI EN 303 645**")
    st.dataframe(criteria_table(ex), hide_index=True, width="stretch",
                 column_config={"Punkty": st.column_config.NumberColumn(format="%.1f"),
                                "Waga": st.column_config.NumberColumn(format="%.1f")})
    provs = sorted({c["provenance"] for c in ex["criteria"]})
    st.caption("Proweniencja: " + "; ".join(f"{p} – {PROVENANCE_HINT[p]}" for p in provs if p in PROVENANCE_HINT))

    st.markdown("**Przepływy danych (reguły F1–F7)**")
    st.dataframe(flows_table(ex), hide_index=True, width="stretch")
    if ex["sensitive_out"] and ex["sensitive_out"]["weak_channel"]:
        cats = ", ".join(d["label"] for d in ex["sensitive_out"]["data"])
        st.warning(f"Dane wrażliwe ({cats}) opuszczają dom przy szyfrowaniu: {ex['sensitive_out']['enc']}.")

    st.markdown("**Ścieżki ataku po segmentacji**")
    lines = []
    if ex["attackers"]:
        lines.append(f"Cenny cel osiągany przez: {', '.join(map(lab, ex['attackers']))} "
                     f"(w płaskiej sieci: {ex['attackers_flat']}).")
    elif ex["valuable"]:
        lines.append(f"Cenny cel – po segmentacji nie osiąga go żadne słabe urządzenie "
                     f"(w płaskiej sieci: {ex['attackers_flat']}).")
    if ex["targets"]:
        lines.append(f"Jako słabe urządzenie osiąga cenne cele: {', '.join(map(lab, ex['targets']))}.")
    if ex["core_reach"]:
        lines.append("Ma drogę do Rdzenia.")
    elif ex["core_reach_flat"]:
        lines.append("W płaskiej sieci miałoby drogę do Rdzenia – segmentacja ją odcina.")
    st.write("\n".join(f"- {x}" for x in lines) if lines else "Brak ścieżek ataku z udziałem tego urządzenia.")


# ---------------------------------------------------------------------------
# Panel boczny
# ---------------------------------------------------------------------------


def sidebar() -> None:
    ss = st.session_state
    with st.sidebar:
        st.markdown("## 🛡️ Segmentacja IoT")
        st.caption("Ocena urządzeń, przydział stref regułami R0–R7 i przepływy F1–F7 dla konfiguracji domu.")
        names = STORE.names()
        labels = {n: svc.scenario_info(n, STORE.load(n))["name"] for n in names}
        st.selectbox("Scenariusz wbudowany", names, index=names.index(ss.scenario_id) if ss.scenario_id in names else 0,
                     format_func=lambda n: labels[n], key="scenario_select", on_change=_on_scenario_change)
        ss.networks = ss.raw["settings"]["iot_networks"]   # konfiguracja jest źródłem prawdy (przed utworzeniem widżetu)
        st.radio("Liczba sieci IoT na routerze", [1, 2, 3], key="networks", horizontal=True,
                 on_change=_on_networks_change,
                 help="Strefy dostępne przy 3 sieciach: S1, S2, S3; przy 2: S1, S3; przy 1: S3 (reguła R7).")
        if ss.raw != svc.scenario_to_raw(STORE.load(ss.scenario_id)):
            st.caption("✏️ Konfiguracja zmieniona względem scenariusza wbudowanego.")
            if st.button("Przywróć scenariusz", width="stretch"):
                load_builtin(ss.scenario_id)
                st.rerun()
        st.divider()
        st.caption("Interfejs nie liczy modelu – wszystkie wyniki pochodzą z silnika `engine` (deterministycznego).")


# ---------------------------------------------------------------------------
# Zakładki
# ---------------------------------------------------------------------------


def tab_overview(an: Analysis) -> None:
    s = an.summary()
    st.markdown(f"**{headline(an)}**")

    c = st.columns(4)
    c[0].metric("Ścieżki ataku → cenne cele", s["pairs"], delta=s["pairs"] - s["pairs_flat"], delta_color="inverse",
                help=f"Słabe urządzenie → cenny cel w tej samej strefie. Płaska sieć: {s['pairs_flat']}.",
                delta_description="vs płaska sieć", border=True)
    c[1].metric("Słabe urządzenia z drogą do Rdzenia", s["core_reach"], delta=s["core_reach"] - s["core_reach_flat"],
                delta_color="inverse", delta_description="vs płaska sieć", border=True,
                help=f"Przez wyjątek do NAS w strefie. Płaska sieć: {s['core_reach_flat']}.")
    c[2].metric("Wyjątki przepływów", s["exceptions"], border=True,
                help="Przepływy poza polityką strefy dopuszczone tylko dla jednego urządzenia (F4, F7).")
    c[3].metric("Odrzucone przepływy", s["rejected"], border=True,
                help="Utrata funkcji zamiast drogi do Rdzenia (F2, F3).")
    c = st.columns(4)
    c[0].metric("Urządzenia IoT", s["iot_devices"], border=True)
    c[1].metric("Słabe urządzenia", s["weak_devices"], border=True,
                help=f"Z < próg albo blokada (z blokadą: {s['blocked_devices']}).")
    c[2].metric("Cenne cele", s["valuable_targets"], border=True, help="K ≥ próg cennego celu.")
    c[3].metric("Dane wrażliwe do chmury", s["sensitive_out"], border=True,
                help=f"Przepływy do chmury z danymi wrażliwymi; przy słabym szyfrowaniu (F5): "
                     f"{s['sensitive_weak_channel']}.")
    st.caption(thresholds_text(an))

    st.subheader("Strefy")
    zones = zone_order(an)
    cols = st.columns(len(zones))
    for col, z in zip(cols, zones):
        members = an.members(z)
        with col.container(border=True):
            zone_header(an, z, len(members))
            st.caption(policy_line(an, z))
            if not members:
                st.write("_pusta_")
            for r in members:
                marks = ""
                if not r.core:
                    marks = (" ⛔" if r.blocked else " ⚠" if r.weak else "") + (" ★" if r.valuable else "")
                z_txt = "" if r.Z is None else f" · Z {f2(r.Z)}"
                st.markdown(f"**{r.device.label}**{marks}  \n"
                            f"<span style='color:#6b7280;font-size:0.85rem'>{r.assignment.rule}{z_txt}"
                            f"{' · Zigbee' if r.zigbee else ''}</span>", unsafe_allow_html=True)
    st.caption("⚠ słabe · ⛔ blokada (wymaganie obowiązkowe EN 303 645) · ★ cenny cel")

    if an.recommendations:
        st.subheader("Rekomendacje")
        for i, rec in enumerate(an.recommendations, 1):
            st.markdown(f"{i}. {rec}")
    if an.warnings:
        with st.expander(f"Ostrzeżenia silnika ({len(an.warnings)})"):
            for w in an.warnings:
                st.markdown(f"- {w}")


def tab_diagram(an: Analysis) -> None:
    ids = list(an.devices)
    c1, c2, c3 = st.columns([1.1, 2.2, 1.4])
    view = c1.segmented_control("Widok", ["Po segmentacji", "Płaska sieć"], default="Po segmentacji",
                                key="dg_view", required=True)
    types = c2.pills("Przepływy", list(FLOW_TYPES), selection_mode="multi", default=["cloud", "cli", "nas"],
                     format_func=lambda t: FLOW_TYPES[t], key="dg_types")
    focus = c3.selectbox("Urządzenie", ["(wszystkie)", *ids], key="dg_focus",
                         format_func=lambda i: i if i == "(wszystkie)" else an.devices[i].device.label)
    o1, o2, _ = st.columns([1, 1, 3])
    attacks = o1.toggle("Ścieżki ataku", value=True, key="dg_attacks")
    details = o2.toggle("Szczegóły urządzeń", value=True, key="dg_details", help="Archetyp, Z, K i reguła w etykiecie.")

    opts = DiagramOptions(flow_types=frozenset(types or ()), attacks=attacks, flat=view == "Płaska sieć",
                          focus=None if focus == "(wszystkie)" else focus, details=details)
    d = network_dot(an, opts)
    st.graphviz_chart(d.dot, width="stretch")
    st.markdown(legend_html(), unsafe_allow_html=True)
    if opts.flat:
        st.caption(f"Płaska sieć (punkt odniesienia): wszystkie urządzenia w jednej sieci, każdy przepływ dozwolony – "
                   f"schemat pokazuje tylko ścieżki ataku ({d.attacks}). Porównaj z widokiem „Po segmentacji”.")
    else:
        drawn = ", ".join(f"{k}: {v}" for k, v in sorted(d.flows.items())) or "brak"
        st.caption(f"Przepływy urządzeń – {drawn}; ścieżki ataku: {d.attacks}. Przepływy do internetu są połączone "
                   f"w jedną strzałkę na strefę (liczba urządzeń, najgorszy status); wybierz urządzenie, aby zobaczyć "
                   f"jego przepływy osobno. Szczegóły w podpowiedziach (najedź na strzałkę, urządzenie lub strefę). "
                   f"Ruch między strefami i do internetu przechodzi przez router.")
    with st.expander("Tekst DOT schematu (do wklejenia w Graphviz)"):
        st.code(d.dot, language="dot")
    if opts.focus:
        st.divider()
        device_detail(an, opts.focus)


def tab_devices(an: Analysis) -> None:
    df = devices_table(an)
    c1, c2 = st.columns([3, 1])
    zones = c1.multiselect("Strefy", [zone_tag(an, z) for z in zone_order(an)], key="dev_zones",
                           placeholder="wszystkie strefy")
    only_weak = c2.toggle("Tylko słabe i zablokowane", key="dev_weak")
    if zones:
        df = df[df["Strefa"].isin(zones)]
    if only_weak:
        df = df[df["Stan"].str.contains("słabe|blokada")]
    gate = an.scenario.rubric.s1_gate.value
    sel = st.dataframe(
        df, hide_index=True, width="stretch", on_select="rerun", selection_mode="single-row", key="dev_table",
        column_order=[c for c in df.columns if c != "id"],
        column_config={
            "Z": st.column_config.ProgressColumn("Z", min_value=0, max_value=10, format="%.2f",
                                                 help=f"Ocena zaufania 0–10; słabe przy Z < {num(gate)}"),
            "K": st.column_config.NumberColumn("K", format="%g", help="Waga funkcji (max punktów funkcji)"),
            "Uzasadnienie": st.column_config.TextColumn(width="large"),
        },
    )
    rows = sel.selection.rows if sel and sel.selection else []
    st.caption("Przepływy: I – chmura producenta, L – ruch z Rdzenia, N – do NAS. Kliknij wiersz, aby zobaczyć "
               "uzasadnienie.")
    if rows:
        st.divider()
        device_detail(an, df.iloc[rows[0]]["id"])


def tab_flows(an: Analysis) -> None:
    s = an.summary()
    c1, c2 = st.columns(2)
    with c1:
        st.subheader(f"Wyjątki ({s['exceptions']})")
        st.caption("Przepływy poza polityką strefy dopuszczone tylko dla jednego urządzenia.")
        st.dataframe(flow_entries_table(an, an.exceptions), hide_index=True, width="stretch")
    with c2:
        st.subheader(f"Odrzucone ({s['rejected']})")
        st.caption("Utrata funkcji zamiast drogi do Rdzenia.")
        st.dataframe(flow_entries_table(an, an.rejected), hide_index=True, width="stretch")

    st.subheader("Dane wrażliwe wychodzące z domu")
    st.caption("Przepływy do chmury producenta z danymi wrażliwymi – segmentacja ich nie blokuje, chroni je tylko "
               "szyfrowanie (kryterium „enc”).")
    st.dataframe(data_out_table(an), hide_index=True, width="stretch")

    st.subheader("Ścieżki ataku")
    c1, c2 = st.columns(2)
    with c1:
        st.markdown(f"**Po segmentacji** ({s['pairs']} + {s['core_reach']} do Rdzenia)")
        st.dataframe(attack_paths_table(an), hide_index=True, width="stretch")
    with c2:
        st.markdown(f"**Płaska sieć** ({s['pairs_flat']} + {s['core_reach_flat']} do Rdzenia)")
        st.dataframe(attack_paths_table(an, flat=True), hide_index=True, width="stretch", height=300)

    with st.expander("Reguły przydziału R0–R7 i przepływów F1–F7"):
        c1, c2 = st.columns(2)
        c1.dataframe(pd.DataFrame(RULES.items(), columns=["Reguła", "Opis"]), hide_index=True, width="stretch")
        c2.dataframe(pd.DataFrame(FLOW_RULES.items(), columns=["Reguła", "Opis"]), hide_index=True, width="stretch")


def tab_config(an: Analysis | None) -> None:
    ss = st.session_state
    raw = ss.raw
    rubric, archetypes = svc.default_data()
    st.caption("Edytuj konfigurację domu i kliknij „Przelicz”. Silnik sprawdza konfigurację przed analizą; "
               "błędne dane nie zastępują ostatniego poprawnego wyniku.")

    with st.form(f"config_{ss.rev}"):
        name = st.text_input("Nazwa domu", raw["name"])
        c1, c2 = st.columns([1, 3])
        with c1:
            st.markdown("**Pomieszczenia**")
            rooms_df = st.data_editor(
                pd.DataFrame([{"id": k, "nazwa": v} for k, v in raw["rooms"].items()]),
                num_rows="dynamic", hide_index=True, width="stretch", key=f"rooms_{ss.rev}",
                column_config={"id": st.column_config.TextColumn("id", required=True),
                               "nazwa": st.column_config.TextColumn("nazwa", required=True)},
            )
        with c2:
            st.markdown("**Urządzenia**")
            dev_df = pd.DataFrame([{
                "id": d["id"], "archetype": d["archetype"], "room": d["room"], "remote": d.get("remote", "relay"),
                "local": bool(d.get("local")), "nas": bool(d.get("nas")),
                "overrides": overrides_text(d.get("overrides")),
                "strefa": zone_tag(an, an.devices[d["id"]].zone) if an and d["id"] in an.devices else "",
            } for d in raw["devices"]])
            devices_df = st.data_editor(
                dev_df, num_rows="dynamic", hide_index=True, width="stretch", key=f"devices_{ss.rev}",
                disabled=["strefa"],
                column_config={
                    "id": st.column_config.TextColumn("id", required=True),
                    "archetype": st.column_config.SelectboxColumn(
                        "archetyp", options=list(archetypes), required=True,
                        help="Klucz archetypu z data/archetypes.yaml (lista pod tabelą)"),
                    "room": st.column_config.SelectboxColumn("pomieszczenie", options=list(raw["rooms"]),
                                                             required=True),
                    "remote": st.column_config.SelectboxColumn(
                        "dostęp zdalny", options=list(REMOTE_MODES), default="relay",
                        help="relay – przez chmurę producenta, vpn – przez VPN domowy, none – brak "
                             "(dla archetypów z chmurą hybrydową)"),
                    "local": st.column_config.CheckboxColumn("lokalnie", default=False,
                                                             help="sterowanie/podgląd lokalny z Rdzenia"),
                    "nas": st.column_config.CheckboxColumn("NAS", default=False, help="zapis/odtwarzanie z NAS"),
                    "overrides": st.column_config.TextColumn(
                        "nadpisania (tested)", help="Stan egzemplarza sprawdzony pomiarem, np. „upd=auto, enc=tls”"),
                    "strefa": st.column_config.TextColumn("strefa (ostatni wynik)"),
                },
            )
        submitted = st.form_submit_button("Przelicz", type="primary")

    if submitted:
        new, errors = editor_to_raw(name, raw, rooms_df, devices_df)
        if not errors:
            try:
                STORE.build(new)
            except SchemaError as exc:
                errors = list(exc.errors)
        if errors:
            ss.errors = errors
        else:
            ss.pop("errors", None)
            set_raw(new)
            st.rerun()
    if ss.get("errors"):
        st.error("Konfiguracja nie przeszła walidacji silnika:\n\n" + "\n".join(f"- {e}" for e in ss.errors))

    with st.expander("Archetypy urządzeń"):
        st.dataframe(pd.DataFrame([{
            "klucz": a.key, "nazwa": a.name, "łączność": a.connectivity, "chmura": a.cloud,
            "funkcje": ", ".join(rubric.capabilities[c].label for c in a.capabilities),
            "lokalnie": a.local_control, "NAS": a.nas_capable,
        } for a in archetypes.values()]), hide_index=True, width="stretch")

    st.subheader("Plik scenariusza")
    c1, c2 = st.columns(2)
    with c1:
        st.download_button("Pobierz scenariusz (YAML)", file_name=f"{ss.scenario_id}_edycja.yaml",
                           data=yaml.safe_dump(raw, allow_unicode=True, sort_keys=False), mime="application/x-yaml",
                           icon="⬇️", help="Działa też w CLI: python -m engine plik.yaml")
    with c2:
        up = st.file_uploader("Wczytaj scenariusz (YAML lub JSON)", type=["yaml", "yml", "json"], key=f"up_{ss.rev}")
        if up is not None:
            try:
                data = yaml.safe_load(up.getvalue().decode("utf-8"))
                if not isinstance(data, dict):
                    raise SchemaError(["plik musi zawierać słownik scenariusza (name, rooms, devices)"])
                data.pop("rubric", None)
                data.pop("archetypes", None)
                set_raw(svc.scenario_to_raw(STORE.build(data)))
                st.rerun()
            except SchemaError as exc:
                st.error("Plik nie przeszedł walidacji:\n\n" + "\n".join(f"- {e}" for e in exc.errors))
            except (yaml.YAMLError, UnicodeDecodeError) as exc:
                st.error(f"Nie można odczytać pliku: {exc}")


def tab_export(an: Analysis) -> None:
    sid = st.session_state.scenario_id
    md, nft, js = to_markdown(an), to_nftables(an), to_json(an)
    c = st.columns(3)
    c[0].download_button("Raport (Markdown)", md, file_name=f"{sid}_raport.md", mime="text/markdown", icon="📄",
                         width="stretch")
    c[1].download_button("Reguły nftables (szkic)", nft, file_name=f"{sid}.nft", mime="text/plain", icon="🧱",
                         width="stretch")
    c[2].download_button("Wynik (JSON)", js, file_name=f"{sid}_wynik.json", mime="application/json", icon="🧾",
                         width="stretch")
    st.caption("Reguły nftables są szkicem wygenerowanym z modelu – do przeglądu, nie były testowane na routerze.")
    with st.expander("Podgląd raportu", expanded=True):
        st.markdown(md)
    with st.expander("Podgląd reguł nftables"):
        st.code(nft, language="bash")


# ---------------------------------------------------------------------------
# Strona
# ---------------------------------------------------------------------------


def main() -> None:
    sidebar()
    an, errors = current_analysis()
    raw = st.session_state.raw
    if an is None:
        st.error("Konfiguracja nie przeszła walidacji:\n\n" + "\n".join(f"- {e}" for e in errors))
        st.stop()
    st.title(an.scenario.name)
    iot = an.summary()["iot_devices"]
    st.caption(f"{len(raw['rooms'])} {plural(len(raw['rooms']), 'pomieszczenie', 'pomieszczenia', 'pomieszczeń')} · "
               f"{len(an.devices)} urządzeń (IoT: {iot}) · sieci IoT: {an.scenario.settings.iot_networks} "
               f"({', '.join(an.zones)})")
    tabs = st.tabs(["📊 Przegląd", "🗺️ Schemat sieci", "📟 Urządzenia", "🔀 Przepływy i ataki", "🏠 Konfiguracja",
                    "📄 Eksport"])
    with tabs[0]:
        tab_overview(an)
    with tabs[1]:
        tab_diagram(an)
    with tabs[2]:
        tab_devices(an)
    with tabs[3]:
        tab_flows(an)
    with tabs[4]:
        tab_config(an)
    with tabs[5]:
        tab_export(an)


main()
