"""Ocena pojedynczego urządzenia: Z (zaufanie) i K (konsekwencje przejęcia).

Z = Σ wᵢ·pᵢ / Σ wᵢ   (atrybut „unknown” → najgorsza wartość skali)
K = max punktów funkcji urządzenia
Blokada: poziom efektywny z `violates` – wymaganie obowiązkowe (M) EN 303 645 niespełnione (reguła R3)
"""

from __future__ import annotations

from dataclasses import dataclass

from .schema import Archetype, Device, Provenance, Scenario


@dataclass(frozen=True)
class CriterionScore:
    criterion: str
    value: str          # wartość zadeklarowana w archetypie / nadpisaniu
    effective: str      # wartość użyta w ocenie (unknown → najgorsza)
    provenance: Provenance
    points: float
    weight: float


@dataclass(frozen=True)
class TrustScore:
    Z: float
    criteria: tuple[CriterionScore, ...]


@dataclass(frozen=True)
class Violation:
    """Niespełnione wymaganie obowiązkowe: kryterium, poziom efektywny i provision EN 303 645."""
    criterion: str
    level: str
    provision: str

    def text(self, scn: Scenario) -> str:
        c = scn.rubric.criteria[self.criterion]
        return f"{c.label.lower()}: {c.levels[self.level].label} ({self.provision})"


def attribute(scn: Scenario, device: Device, criterion: str) -> tuple[str, Provenance]:
    """Wartość atrybutu egzemplarza: nadpisanie (tested) albo wartość archetypu."""
    if criterion in device.overrides:
        return device.overrides[criterion], Provenance.TESTED
    at = scn.arch(device).attributes[criterion]
    return at.value, at.provenance


def effective_value(scn: Scenario, device: Device, criterion: str) -> str:
    """Wartość używana w modelu: dla pochodzenia „unknown” najgorsza wartość skali."""
    value, prov = attribute(scn, device, criterion)
    if prov is Provenance.UNKNOWN:
        return scn.rubric.criteria[criterion].worst_key
    return value


def trust_score(scn: Scenario, device: Device) -> TrustScore:
    sw = s = 0.0
    rows = []
    for key, crit in scn.rubric.criteria.items():
        value, prov = attribute(scn, device, key)
        eff = crit.worst_key if prov is Provenance.UNKNOWN else value
        pts = crit.levels[eff].points
        w = crit.weight.value
        sw += w
        s += w * pts
        rows.append(CriterionScore(key, value, eff, prov, pts, w))
    return TrustScore(Z=s / sw if sw else 0.0, criteria=tuple(rows))


def consequence(scn: Scenario, arch: Archetype) -> float:
    caps = scn.rubric.capabilities
    return max([0, *(caps[c].points for c in arch.capabilities)])



def violations(scn: Scenario, device: Device) -> tuple[Violation, ...]:
    """Wymagania obowiązkowe niespełnione przez wartości efektywne egzemplarza („unknown” → najgorszy poziom)."""
    out = []
    for key, crit in scn.rubric.criteria.items():
        eff = effective_value(scn, device, key)
        if crit.levels[eff].violates:
            out.append(Violation(key, eff, crit.levels[eff].violates))
    return tuple(out)
