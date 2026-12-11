from __future__ import annotations

import json
from pathlib import Path

import pytest

from engine import load_scenario

ROOT = Path(__file__).resolve().parent.parent
SCENARIOS = ROOT / "scenarios"
FIXTURES = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="session")
def dom7():
    return load_scenario(SCENARIOS / "dom7.yaml")


def load_prototype_reference() -> list[dict]:
    with open(FIXTURES / "prototype_dom7.json", encoding="utf-8") as fh:
        return json.load(fh)["cases"]
