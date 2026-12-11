from __future__ import annotations

import pytest

from engine.schema import Provenance
from engine.scoring import consequence, effective_value, exposure, intrinsic_risk, trust_score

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


def test_confidence_counts_declared_and_tested():
    scn, d = _one("cheap_cam")
    assert trust_score(scn, d).confidence == 0
    scn, d = _one("cheap_cam", overrides={"enc": "tls", "upd": "auto"})
    ts = trust_score(scn, d)
    assert ts.confidence == pytest.approx(0.4)
    assert ts.Z == pytest.approx(0.3 + 0.2 * 9 + 0.2 * 9)


def test_z_delta_is_clamped():
    scn, d = _one("cheap_cam")
    assert trust_score(scn, d, -1).Z == 0
    scn, d = _one("lock")
    assert trust_score(scn, d, 5).Z == 10


def test_consequence_is_max_capability():
    scn, _ = _one("tv")
    assert consequence(scn, ARCHETYPES["tv"]) == 8       # media 5, mic 8
    assert consequence(scn, ARCHETYPES["cheap_cam"]) == 9


def test_intrinsic_risk_formula():
    scn, _ = _one("tv")
    assert intrinsic_risk(scn, 5.0, 8) == pytest.approx((10 - 5) * (0.4 + 0.06 * 8))


@pytest.mark.parametrize(
    "archetype, remote, E",
    [("cheap_cam", "relay", 1.0), ("cheap_cam", "none", 1.0), ("lock", "relay", 1.0), ("lock", "vpn", 0.55),
     ("lock", "none", 0.35), ("zb_bulb", "relay", 0.35)],
)
def test_exposure(archetype, remote, E):
    scn, d = _one(archetype, remote=remote)
    assert exposure(scn, d) == E
