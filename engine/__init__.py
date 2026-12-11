"""Silnik segmentacji sieci smart home.

Na podstawie konfiguracji domu (archetypy urządzeń, pomieszczenia, liczba sieci IoT) ocenia urządzenia,
przydziela je do stref sieci regułami decyzyjnymi i generuje dozwolone przepływy. Silnik jest deterministyczny
i nie ma UI.

Przykład:
    from engine import load_scenario, analyze, to_markdown
    print(to_markdown(analyze(load_scenario("scenarios/dom_rodzinny.yaml"))))
"""

from .exports import to_dict, to_json, to_markdown, to_nftables
from .results import Analysis, analyze
from .schema import (
    Provenance, Scenario, SchemaError, build_scenario, load_archetypes, load_rubric, load_scenario, merge_scenario,
)

__all__ = [
    "Analysis", "Provenance", "Scenario", "SchemaError",
    "analyze", "build_scenario", "load_archetypes", "load_rubric", "load_scenario", "merge_scenario",
    "to_dict", "to_json", "to_markdown", "to_nftables",
]
