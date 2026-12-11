from __future__ import annotations

import pytest

from engine.schema import Provenance
from engine.scoring import consequence, effective_value, needs_cloud, trust_score

from .helpers import ARCHETYPES, scenario


def _one(archetype, **kw):
    scn = scenario([{"id": "d", "archetype": archetype, "room": "sal", **kw}])
    return scn, scn.device("d")


@pytest.mark.parametrize(
    "archetype, Z",
    [
        # Ręcznie: Σ wᵢ·pᵢ / Σ wᵢ, Σ wᵢ = 1.
        ("cheap_cam", 0.15 * 2),                                       # enc unknown → 0; surf many → 2
        ("hub", 0.2 * 10 + 0.2 * 9 + 0.15 * 10 + 0.2 * 9 + 0.15 * 6 + 0.1 * 5),  # 8,5
        ("tv", 0.2 * 6 + 0.2 * 4 + 0.15 * 5 + 0.2 * 9 + 0.15 * 2 + 0.1 * 5),     # 5,35
        ("zb_bulb", 0.2 * 6 + 0.2 * 4 + 0.15 * 5 + 0.2 * 9 + 0.15 * 10 + 0.1 * 10),  # 7,05
        ("lock", 0.2 * 10 + 0.2 * 9 + 0.15 * 10 + 0.2 * 9 + 0.15 * 10 + 0.1 * 5),   # 9,1
    ],
)
def test_trust_score(archetype, Z):
    scn, d = _one(archetype)
    assert trust_score(scn, d).Z == pytest.approx(Z)


def test_unknown_takes_worst_value():
    scn, d = _one("cheap_cam")
    assert ARCHETYPES["cheap_cam"].attributes["enc"].value == "partial"
    assert effective_value(scn, d, "enc") == "none"
    row = next(r for r in trust_score(scn, d).criteria if r.criterion == "enc")
    assert row.points == 0 and row.provenance is Provenance.UNKNOWN


def test_tested_override_replaces_archetype_value():
    scn, d = _one("cheap_cam", overrides={"enc": "tls", "upd": "auto"})
    ts = trust_score(scn, d)
    assert ts.Z == pytest.approx(0.3 + 0.2 * 9 + 0.2 * 9)
    assert {r.criterion: r.provenance for r in ts.criteria}["enc"] is Provenance.TESTED


def test_consequence_is_max_capability():
    scn, _ = _one("tv")
    assert consequence(scn, ARCHETYPES["tv"]) == 8       # media 5, mic 8
    assert consequence(scn, ARCHETYPES["cheap_cam"]) == 9


@pytest.mark.parametrize(
    "archetype, remote, cloud",
    [("cheap_cam", "relay", True), ("cheap_cam", "none", True), ("lock", "relay", True), ("lock", "vpn", False),
     ("lock", "none", False), ("hub", "none", False)],
)
def test_needs_cloud(archetype, remote, cloud):
    scn, d = _one(archetype, remote=remote)
    assert needs_cloud(ARCHETYPES[archetype], d) is cloud
