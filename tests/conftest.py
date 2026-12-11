from __future__ import annotations

from pathlib import Path

import pytest

from engine import load_scenario

ROOT = Path(__file__).resolve().parent.parent
SCENARIOS = ROOT / "scenarios"
REFERENCE = "dom_rodzinny"   # scenariusz referencyjny: 7 pomieszczeń, 20 urządzeń (CLAUDE.md – studium przypadku)


@pytest.fixture(scope="session")
def ref():
    return load_scenario(SCENARIOS / f"{REFERENCE}.yaml")
