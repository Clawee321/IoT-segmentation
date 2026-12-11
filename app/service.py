"""Warstwa między API a silnikiem: dane frameworku, scenariusze wbudowane, budowa scenariusza z żądania,
analiza i formaty wyniku. Bez zależności od FastAPI – można jej używać też z innego GUI.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from engine import (
    Analysis, ModelOptions, Scenario, SchemaError, analyze, build_scenario, load_archetypes, load_rubric,
    load_scenario, merge_scenario, to_csv, to_dict, to_json, to_markdown, to_nftables,
)
from engine import experiments as ex
from engine.schema import Archetype, Rubric, Sourced

ROOT = Path(__file__).resolve().parent.parent
SCENARIOS_DIR = ROOT / "scenarios"
NAME_RE = re.compile(r"^[A-Za-z0-9_-]+$")

MEDIA_TYPES = {
    "json": "application/json",
    "md": "text/markdown; charset=utf-8",
    "csv": "text/csv; charset=utf-8",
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
    m = rub.model
    return {
        "criteria": {
            k: {
                "label": c.label, "source": c.source, "refs": list(c.refs), "weight": _sourced(c.weight),
                "worst": c.worst_key,
                "levels": {
                    lk: {"label": lv.label, "points": lv.points, "source": lv.source, "note": lv.note}
                    for lk, lv in c.levels.items()
                },
            }
            for k, c in rub.criteria.items()
        },
        "capabilities": {
            k: {"label": c.label, "points": c.points, "source": c.source} for k, c in rub.capabilities.items()
        },
        "s1_gate": _sourced(rub.s1_gate),
        "model": {
            "risk_base": _sourced(m.risk_base),
            "risk_k_slope": _sourced(m.risk_k_slope),
            "exposure": {k: _sourced(v) for k, v in m.exposure.items()},
            "impact_k_divisor": _sourced(m.impact_k_divisor),
            "impact_cap": _sourced(m.impact_cap),
            "impact_core_bonus": _sourced(m.impact_core_bonus),
            "options": dict(m.options.__dict__),
        },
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
        "settings": {"lambda": scn.settings.lam, "iot_networks": scn.settings.iot_networks},
        "rooms": dict(scn.rooms),
        "devices": devices,
    }


def scenario_info(name: str, scn: Scenario) -> dict[str, Any]:
    iot = sum(1 for d in scn.devices if not scn.arch(d).core)
    return {
        "id": name, "name": scn.name, "devices": len(scn.devices), "iot_devices": iot,
        "rooms": len(scn.rooms), "settings": {"lambda": scn.settings.lam, "iot_networks": scn.settings.iot_networks},
    }


def apply_options(scn: Scenario, *, lam: float | None = None, networks: int | None = None,
                  prototype_compat: bool = False) -> Scenario:
    """Nadpisania jak w CLI: --lam, --networks, --prototype-compat."""
    if lam is not None or networks is not None:
        scn = scn.with_settings(lam=lam, iot_networks=networks)
    if prototype_compat:
        scn = scn.with_options(ModelOptions.prototype())
    return scn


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
    return {"json": to_json, "md": to_markdown, "csv": to_csv, "nft": to_nftables}[fmt](an)


def run_analysis(scn: Scenario, *, verify: bool = False, sensitivity: bool = False) -> Analysis:
    return analyze(scn, with_sensitivity=sensitivity, with_verification=verify)


def parameters_list(scn: Scenario) -> list[dict[str, Any]]:
    return [
        {"name": p.name, "label": p.label, "group": p.group, "value": p.value(scn), "direction": p.direction,
         "mode": p.mode, "lo": p.lo, "hi": p.hi}
        for p in ex.parameters(scn).values()
    ]


def run_sweep(scn: Scenario, param: str, values: list[float] | None, refine: bool) -> ex.Sweep:
    if values is not None and not values:
        raise SchemaError(["values: podaj co najmniej jedną wartość albo pomiń pole (domyślna siatka)"])
    return ex.sweep(scn, param, values, refine=refine)


def run_summary(scn: Scenario, params: list[str] | None) -> ex.Summary:
    if params is not None:
        for name in params:
            ex.get_param(scn, name)   # nieznana nazwa → SchemaError z listą dostępnych
    return ex.summary(scn, params)


def render_experiment(obj: ex.Sweep | ex.Summary, fmt: str) -> str | dict[str, Any]:
    if isinstance(obj, ex.Sweep):
        return {"json": ex.sweep_to_dict, "md": ex.sweep_to_markdown, "csv": ex.sweep_to_csv}[fmt](obj)
    return {"json": ex.summary_to_dict, "md": ex.summary_to_markdown, "csv": ex.summary_to_csv}[fmt](obj)


__all__ = [
    "MEDIA_TYPES", "NotFound", "ScenarioStore", "SCENARIOS_DIR", "analysis_payload", "apply_options",
    "archetype_to_dict", "default_data", "explain_device", "parameters_list", "render_analysis",
    "render_experiment", "rubric_to_dict", "run_analysis", "run_summary", "run_sweep", "scenario_info",
    "scenario_to_raw",
]
