"""Warstwa między API a silnikiem: dane frameworku, scenariusze wbudowane, budowa scenariusza z żądania,
analiza, formaty wyniku i widok dla interfejsu graficznego. Bez zależności od FastAPI.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from engine import (
    Analysis, Scenario, SchemaError, analyze, build_scenario, load_archetypes, load_rubric, load_scenario,
    merge_scenario, to_dict, to_json, to_markdown, to_nftables,
)
from engine.flows import FLOW_RULES
from engine.fmt import f0, num, plural
from engine.rules import CORE, RULES, nas_id
from engine.schema import Archetype, Rubric, Sourced

ROOT = Path(__file__).resolve().parent.parent
SCENARIOS_DIR = ROOT / "scenarios"
NAME_RE = re.compile(r"^[A-Za-z0-9_-]+$")

MEDIA_TYPES = {
    "json": "application/json",
    "md": "text/markdown; charset=utf-8",
    "nft": "text/plain; charset=utf-8",
}


class NotFound(LookupError):
    """Brak zasobu (scenariusza, urządzenia) – w API odpowiedź 404."""


# ---------------------------------------------------------------------------
# Dane frameworku
# ---------------------------------------------------------------------------


@lru_cache(maxsize=1)
def default_data() -> tuple[Rubric, dict[str, Archetype]]:
    """Rubryka i archetypy z `data/` (wczytane raz; silnik ich nie modyfikuje)."""
    rubric = load_rubric()
    return rubric, load_archetypes(None, rubric)


def _sourced(s: Sourced) -> dict[str, Any]:
    return {"value": s.value, "source": s.source, "assumption": s.is_assumption}


def rubric_to_dict(rub: Rubric) -> dict[str, Any]:
    return {
        "criteria": {
            k: {
                "label": c.label, "source": c.source, "refs": list(c.refs), "weight": _sourced(c.weight),
                "worst": c.worst_key,
                "levels": {
                    lk: {"label": lv.label, "points": lv.points, "source": lv.source, "note": lv.note,
                         "violates": lv.violates}
                    for lk, lv in c.levels.items()
                },
            }
            for k, c in rub.criteria.items()
        },
        "capabilities": {
            k: {"label": c.label, "points": c.points, "source": c.source, "data": c.data}
            for k, c in rub.capabilities.items()
        },
        "data_categories": {
            k: {"label": c.label, "sensitive": c.sensitive, "source": c.source} for k, c in rub.data_categories.items()
        },
        "s1_gate": _sourced(rub.s1_gate),
        "target_threshold": _sourced(rub.target_threshold),
        "near_gate_margin": _sourced(rub.near_gate_margin),
        "rules": dict(RULES),
        "flow_rules": dict(FLOW_RULES),
        "zones": {
            k: {"label": z.label, "vlan": z.vlan, "iot": z.iot, "description": z.description, "allows": dict(z.allows)}
            for k, z in rub.zones.items()
        },
        "zone_policy_source": rub.zone_policy_source,
        "zone_policy_refs": list(rub.zone_policy_refs),
        "networks": {str(n): list(z) for n, z in rub.networks.items()},
        "warnings": list(rub.warnings),
    }


def archetype_to_dict(a: Archetype) -> dict[str, Any]:
    return {
        "key": a.key, "name": a.name, "connectivity": a.connectivity, "cloud": a.cloud,
        "capabilities": list(a.capabilities), "core": a.core, "hub": a.hub, "local_control": a.local_control,
        "nas_capable": a.nas_capable, "core_client": a.core_client, "core_client_label": a.core_client_label,
        "attributes": {
            k: {"value": at.value, "provenance": at.provenance.value, "note": at.note}
            for k, at in a.attributes.items()
        },
    }


# ---------------------------------------------------------------------------
# Scenariusze
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ScenarioStore:
    """Scenariusze wbudowane: pliki `<nazwa>.yaml` w jednym katalogu (nazwa = nazwa pliku bez rozszerzenia)."""

    directory: Path = SCENARIOS_DIR

    def names(self) -> list[str]:
        return sorted(p.stem for p in self.directory.glob("*.yaml") if NAME_RE.match(p.stem))

    def path(self, name: str) -> Path:
        p = self.directory / f"{name}.yaml"
        if not NAME_RE.match(name) or not p.is_file():
            raise NotFound(f"Nie znaleziono scenariusza „{name}”. Dostępne: {', '.join(self.names())}")
        return p

    def load(self, name: str) -> Scenario:
        return load_scenario(self.path(name))

    def build(self, raw: dict[str, Any]) -> Scenario:
        """Scenariusz z żądania: rozwija `extends` (tylko scenariusze wbudowane) i waliduje silnikiem."""
        raw = dict(raw)
        if "extends" in raw:
            try:
                raw["extends"] = self.path(str(raw["extends"])).name
            except NotFound as exc:
                raise SchemaError([f"extends: {exc}"]) from None
            raw = merge_scenario(raw, self.directory)
        rubric, archetypes = default_data()
        return build_scenario(raw, rubric, archetypes)


def scenario_to_raw(scn: Scenario) -> dict[str, Any]:
    """Definicja scenariusza po rozwinięciu `extends` – w formacie żądania (można ją edytować i odesłać)."""
    devices = []
    for d in scn.devices:
        item: dict[str, Any] = {"id": d.id, "archetype": d.archetype, "room": d.room, "remote": d.remote}
        if d.local:
            item["local"] = True
        if d.nas:
            item["nas"] = True
        if d.overrides:
            item["overrides"] = dict(d.overrides)
        devices.append(item)
    return {
        "name": scn.name,
        "settings": {"iot_networks": scn.settings.iot_networks},
        "rooms": dict(scn.rooms),
        "devices": devices,
    }


def scenario_info(name: str, scn: Scenario) -> dict[str, Any]:
    iot = sum(1 for d in scn.devices if not scn.arch(d).core)
    return {
        "id": name, "name": scn.name, "devices": len(scn.devices), "iot_devices": iot,
        "rooms": len(scn.rooms), "settings": {"iot_networks": scn.settings.iot_networks},
    }


def apply_options(scn: Scenario, *, networks: int | None = None) -> Scenario:
    """Nadpisanie jak w CLI: --networks."""
    return scn.with_settings(iot_networks=networks)


# ---------------------------------------------------------------------------
# Analiza i formaty
# ---------------------------------------------------------------------------


def explain_device(an: Analysis, device_id: str) -> dict[str, Any]:
    try:
        an.scenario.device(device_id)
    except KeyError:
        raise NotFound(f"Brak urządzenia „{device_id}” w scenariuszu „{an.scenario.name}”") from None
    return an.explain(device_id)


def analysis_payload(an: Analysis, *, explain: bool = False) -> dict[str, Any]:
    out = to_dict(an)
    if explain:
        out["explanations"] = {d.id: an.explain(d.id) for d in an.scenario.devices}
    return out


def render_analysis(an: Analysis, fmt: str) -> str:
    return {"json": to_json, "md": to_markdown, "nft": to_nftables}[fmt](an)


def run_analysis(scn: Scenario) -> Analysis:
    return analyze(scn)


# ---------------------------------------------------------------------------
# Widok dla interfejsu graficznego (frontend React) – tylko wybór i opis pól wyniku, bez logiki modelu
# ---------------------------------------------------------------------------


def zone_order(an: Analysis) -> list[str]:
    """Strefy do wyświetlenia: Rdzeń, strefy IoT dostępne przy tej liczbie sieci, „brak huba”, jeśli zajęta."""
    return [CORE, *an.zones, *(["X"] if an.members("X") else [])]


def headline(an: Analysis) -> str:
    """Wniosek w jednym zdaniu – z liczników `Analysis.summary()`."""
    s = an.summary()
    parts = []
    if s["pairs_flat"] or s["pairs"]:
        pct = (f" (−{f0(100 * (1 - s['pairs'] / s['pairs_flat']))}%)"
               if s["pairs_flat"] and s["pairs"] < s["pairs_flat"] else "")
        parts.append(f"ścieżki ataku na cenne cele: {s['pairs_flat']} → {s['pairs']}{pct}")
    parts.append(f"słabe urządzenia z drogą do Rdzenia: {s['core_reach_flat']} → {s['core_reach']}")
    cost = (f"kosztem {s['exceptions']} {plural(s['exceptions'], 'wyjątku', 'wyjątków', 'wyjątków')} "
            f"i {s['rejected']} "
            f"{plural(s['rejected'], 'odrzuconego przepływu', 'odrzuconych przepływów', 'odrzuconych przepływów')}")
    return "Segmentacja względem płaskiej sieci – " + "; ".join(parts) + f", {cost}."


def thresholds_text(an: Analysis) -> str:
    rub = an.scenario.rubric
    return (f"Próg słabego urządzenia: Z < {num(rub.s1_gate.value)}; cenny cel: K ≥ {num(rub.target_threshold.value)} "
            f"(oba progi – ZAŁOŻENIE, docs/model.md).")


def view_payload(an: Analysis) -> dict[str, Any]:
    """Wynik do wyświetlenia w interfejsie: `engine.to_dict` z uzasadnieniami wszystkich urządzeń oraz opisy
    (nazwy urządzeń, pomieszczeń, archetypów i stref, polityka stref, kolory schematu, wniosek, progi)."""
    from .diagram import palette

    scn, rub = an.scenario, an.scenario.rubric
    out = analysis_payload(an, explain=True)
    for d in out["devices"]:
        r = an.devices[d["id"]]
        d.update(label=r.device.label, room_label=scn.rooms.get(r.device.room, r.device.room),
                 archetype_label=r.arch.name)
    zones = {}
    for z in zone_order(an):
        policy = rub.zones.get(z)
        zones[z] = {
            "code": z, "label": an.zone_label(z), "iot": bool(policy and policy.iot),
            "vlan": policy.vlan if policy else None, "description": policy.description if policy else None,
            "allows": dict(policy.allows) if policy else {}, "members": [r.id for r in an.members(z)],
        }
    out.update(
        scenario_raw=scenario_to_raw(scn),
        zone_order=zone_order(an),
        zone_info=zones,
        rooms=dict(scn.rooms),
        nas=nas_id(scn),
        headline=headline(an),
        thresholds={"s1_gate": rub.s1_gate.value, "target_threshold": rub.target_threshold.value,
                    "text": thresholds_text(an)},
        rules=dict(RULES),
        flow_rules=dict(FLOW_RULES),
        data_categories={k: {"label": c.label, "sensitive": c.sensitive} for k, c in rub.data_categories.items()},
        palette=palette(),
    )
    return out


__all__ = [
    "MEDIA_TYPES", "NotFound", "ScenarioStore", "SCENARIOS_DIR", "analysis_payload", "apply_options",
    "archetype_to_dict", "default_data", "explain_device", "headline", "render_analysis", "rubric_to_dict",
    "run_analysis", "scenario_info", "scenario_to_raw", "thresholds_text", "view_payload", "zone_order",
]
