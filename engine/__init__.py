"""Silnik segmentacji sieci smart home.

Na podstawie konfiguracji domu (archetypy urządzeń, pomieszczenia, ustawienia) ocenia urządzenia,
przydziela je do stref sieci i generuje dozwolone przepływy. Silnik jest deterministyczny i nie ma UI.

Przykład:
    from engine import load_scenario, analyze, to_markdown
    an = analyze(load_scenario("scenarios/dom_rodzinny.yaml"), with_verification=True)
    print(to_markdown(an))
"""

from .exports import to_csv, to_dict, to_json, to_markdown, to_nftables
from .results import Analysis, analyze
from .schema import (
    ModelOptions, Provenance, Scenario, SchemaError, build_scenario, load_archetypes, load_rubric, load_scenario,
    merge_scenario,
)

__all__ = [
    "Analysis", "ModelOptions", "Provenance", "Scenario", "SchemaError",
    "analyze", "build_scenario", "load_archetypes", "load_rubric", "load_scenario", "merge_scenario",
    "to_csv", "to_dict", "to_json", "to_markdown", "to_nftables",
]
