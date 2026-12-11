"""Tabele i teksty interfejsu budowane z wyniku silnika (bez logiki modelu, bez zależności od Streamlit).

Każda wartość pochodzi z `engine.Analysis` albo z `Analysis.explain`; moduł tylko wybiera pola i nadaje im polskie
nagłówki. Testy: tests/test_ui.py.
"""

from __future__ import annotations

from typing import Any

import pandas as pd

from engine import Analysis
from engine.fmt import f0, num, plural
from engine.rules import CORE, nas_id

ZONE_MARK = {"C": "⬛", "S1": "🟦", "S2": "🟧", "S3": "🟩", "X": "⬜"}   # kolor strefy obok jej kodu (nie zamiast)
POLICY_ITEMS = (("cloud", "chmura producenta"), ("upd", "serwery aktualizacji"), ("cli", "ruch z Rdzenia"))
PROVENANCE_HINT = {
    "declared": "deklaracja producenta – niesprawdzona pomiarem",
    "tested": "sprawdzone pomiarem egzemplarza (ETSI TS 103 701)",
    "assumed": "hipoteza o klasie urządzeń – do sprawdzenia",
    "unknown": "brak danych – silnik przyjmuje najgorszą wartość skali",
}


def zone_tag(an: Analysis, zone: str) -> str:
    """„🟦 S1 · zaufane” – znacznik koloru, kod i nazwa strefy."""
    label = an.zone_label(zone)
    text = label if label.startswith(zone) else f"{zone} · {label}"
    return f"{ZONE_MARK.get(zone, '▫️')} {text}"


def zone_order(an: Analysis) -> list[str]:
    """Strefy do wyświetlenia: Rdzeń, strefy IoT dostępne przy tej liczbie sieci, „brak huba”, jeśli zajęta."""
    return [CORE, *an.zones, *(["X"] if an.members("X") else [])]


def device_state(r) -> str:
    if r.core:
        return "zasób Rdzenia"
    parts = []
    if r.blocked:
        parts.append("⛔ blokada")
    elif r.weak:
        parts.append("⚠ słabe")
    if r.valuable:
        parts.append("★ cenny cel")
    if r.assignment.near_gate:
        parts.append("± blisko progu")
    return ", ".join(parts) or "—"


def devices_table(an: Analysis) -> pd.DataFrame:
    scn = an.scenario
    rows = []
    for r in an.devices.values():
        rows.append({
            "id": r.id,
            "Urządzenie": r.device.label,
            "Pomieszczenie": scn.rooms.get(r.device.room, r.device.room),
            "Archetyp": r.arch.name,
            "Strefa": zone_tag(an, r.zone),
            "Reguła": r.assignment.rule,
            "Z": r.Z,
            "K": None if r.core else r.K,
            "Stan": device_state(r),
            "Przepływy": "—" if r.core else r.profile.code,
            "Uzasadnienie": r.assignment.reason,
        })
    return pd.DataFrame(rows)


def flow_entries_table(an: Analysis, entries) -> pd.DataFrame:
    scn = an.scenario
    return pd.DataFrame([{
        "Urządzenie": scn.device(x.device).label,
        "Strefa": zone_tag(an, x.zone),
        "Przepływ": x.flow.label,
        "Kierunek": x.direction,
        "Port": x.flow.port,
        "Reguła": x.rule,
        "Powód": x.reason,
    } for x in entries], columns=["Urządzenie", "Strefa", "Przepływ", "Kierunek", "Port", "Reguła", "Powód"])


def data_out_table(an: Analysis) -> pd.DataFrame:
    scn, cats = an.scenario, an.scenario.rubric.data_categories
    return pd.DataFrame([{
        "Urządzenie": scn.device(x.device).label,
        "Strefa": zone_tag(an, x.zone),
        "Przepływ": x.flow.label,
        "Dane wrażliwe": ", ".join(cats[k].label for k in x.categories),
        "Szyfrowanie": x.enc_label or "—",
        "Słaby kanał (F5)": x.weak_channel,
    } for x in an.data_out], columns=["Urządzenie", "Strefa", "Przepływ", "Dane wrażliwe", "Szyfrowanie",
                                      "Słaby kanał (F5)"])


def attack_paths_table(an: Analysis, *, flat: bool = False) -> pd.DataFrame:
    scn = an.scenario
    paths = an.flat_paths if flat else an.paths
    rows = [{
        "Słabe urządzenie (wejście)": scn.device(a).label,
        "Strefa wejścia": zone_tag(an, an.devices[a].zone),
        "Cel": scn.device(t).label,
        "Strefa celu": zone_tag(an, an.devices[t].zone),
    } for a, t in paths.pairs]
    rows += [{
        "Słabe urządzenie (wejście)": scn.device(a).label,
        "Strefa wejścia": zone_tag(an, an.devices[a].zone),
        "Cel": "Rdzeń (NAS)" if nas_id(scn) else "Rdzeń",
        "Strefa celu": zone_tag(an, CORE),
    } for a in paths.core_reach]
    return pd.DataFrame(rows, columns=["Słabe urządzenie (wejście)", "Strefa wejścia", "Cel", "Strefa celu"])


def criteria_table(ex: dict[str, Any]) -> pd.DataFrame:
    return pd.DataFrame([{
        "Kryterium": c["criterion"],
        "Wartość": c["value"],
        "Przyjęta do oceny": c["effective"],
        "Proweniencja": c["provenance_label"],
        "Punkty": c["points"],
        "Waga": c["weight"],
        "Blokada": c["violates"] or "",
        "Źródło": c["source"],
    } for c in ex.get("criteria", [])])


def flows_table(ex: dict[str, Any]) -> pd.DataFrame:
    return pd.DataFrame([{
        "Przepływ": f["label"],
        "Port": f["port"],
        "Status": f["status"],
        "Reguła": f["rule"],
        "Dane": ", ".join(d["label"] + (" (wrażliwe)" if d["sensitive"] else "") for d in f["data"]) or "—",
        "Powód": f["reason"],
    } for f in ex.get("flows", [])], columns=["Przepływ", "Port", "Status", "Reguła", "Dane", "Powód"])


# ---------------------------------------------------------------------------
# Edycja konfiguracji: tabele edytora ↔ scenariusz (format pliku YAML); walidację robi silnik
# ---------------------------------------------------------------------------


def _cell(v: Any) -> str:
    if v is None:
        return ""
    try:
        if pd.isna(v):
            return ""
    except (TypeError, ValueError):
        pass
    return str(v).strip()


def _flag(v: Any) -> bool:
    return _cell(v).lower() in ("true", "1", "tak")


def overrides_text(o: dict[str, str] | None) -> str:
    """Nadpisania egzemplarza w jednej komórce: „upd=auto, enc=tls”."""
    return ", ".join(f"{k}={v}" for k, v in (o or {}).items())


def parse_overrides(text: str, where: str, errors: list[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for part in filter(None, (x.strip() for x in text.split(","))):
        k, sep, v = part.partition("=")
        if not sep or not k.strip() or not v.strip():
            errors.append(f"{where}: nadpisania w formacie „kryterium=wartość, …”, otrzymano „{part}”")
            continue
        out[k.strip()] = v.strip()
    return out


def editor_to_raw(name: str, raw: dict[str, Any], rooms: pd.DataFrame, devices: pd.DataFrame
                  ) -> tuple[dict[str, Any], list[str]]:
    """Scenariusz z tabel edytora (kolumny pomieszczeń: id, nazwa; urządzeń: id, archetype, room, remote, local,
    nas, overrides). Puste wiersze są pomijane. Zwraca (scenariusz, błędy formatu nadpisań)."""
    errors: list[str] = []
    room_map = {}
    for _, row in rooms.iterrows():
        rid = _cell(row["id"])
        if rid:
            room_map[rid] = _cell(row["nazwa"]) or rid
    devs = []
    for _, row in devices.iterrows():
        did = _cell(row["id"])
        if not did:
            continue
        item: dict[str, Any] = {"id": did, "archetype": _cell(row["archetype"]), "room": _cell(row["room"]),
                                "remote": _cell(row["remote"]) or "relay"}
        if _flag(row["local"]):
            item["local"] = True
        if _flag(row["nas"]):
            item["nas"] = True
        ov = parse_overrides(_cell(row["overrides"]), f"urządzenie „{did}”", errors)
        if ov:
            item["overrides"] = ov
        devs.append(item)
    new = {"name": name.strip() or raw["name"], "settings": dict(raw["settings"]), "rooms": room_map,
           "devices": devs}
    return new, errors


def headline(an: Analysis) -> str:
    """Wniosek w jednym zdaniu – z liczników `Analysis.summary()`."""
    s = an.summary()
    parts = []
    if s["pairs_flat"] or s["pairs"]:
        pct = f" (−{f0(100 * (1 - s['pairs'] / s['pairs_flat']))}%)" if s["pairs_flat"] and s["pairs"] < s["pairs_flat"] else ""
        parts.append(f"ścieżki ataku na cenne cele: {s['pairs_flat']} → {s['pairs']}{pct}")
    parts.append(f"słabe urządzenia z drogą do Rdzenia: {s['core_reach_flat']} → {s['core_reach']}")
    cost = (f"kosztem {s['exceptions']} {plural(s['exceptions'], 'wyjątku', 'wyjątków', 'wyjątków')} "
            f"i {s['rejected']} {plural(s['rejected'], 'odrzuconego przepływu', 'odrzuconych przepływów', 'odrzuconych przepływów')}")
    return "Segmentacja względem płaskiej sieci – " + "; ".join(parts) + f", {cost}."


def thresholds_text(an: Analysis) -> str:
    rub = an.scenario.rubric
    return (f"Próg słabego urządzenia: Z < {num(rub.s1_gate.value)}; cenny cel: K ≥ {num(rub.target_threshold.value)} "
            f"(oba progi – ZAŁOŻENIE, docs/model.md).")


__all__ = [
    "POLICY_ITEMS", "PROVENANCE_HINT", "ZONE_MARK", "attack_paths_table", "criteria_table", "data_out_table",
    "device_state", "editor_to_raw", "overrides_text", "parse_overrides", "devices_table", "flow_entries_table", "flows_table", "headline", "thresholds_text", "zone_order",
    "zone_tag",
]
