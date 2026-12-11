"""Ocena pojedynczego urządzenia: Z (zaufanie), K (konsekwencje), R (ryzyko wewnętrzne), E (ekspozycja).

Z = Σ wᵢ·pᵢ / Σ wᵢ   (atrybut „unknown” → najgorsza wartość skali)
K = max punktów funkcji urządzenia
R = (10 − Z) · (risk_base + risk_k_slope · K)
E = wartość z rubryki zależna od trybu dostępu zdalnego (chmura / VPN / brak) lub Zigbee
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
    confidence: float   # udział wag kryteriów o pochodzeniu declared/tested
    criteria: tuple[CriterionScore, ...]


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


def trust_score(scn: Scenario, device: Device, z_delta: float = 0.0) -> TrustScore:
    sw = s = known = 0.0
    rows = []
    for key, crit in scn.rubric.criteria.items():
        value, prov = attribute(scn, device, key)
        eff = crit.worst_key if prov is Provenance.UNKNOWN else value
        pts = crit.levels[eff].points
        w = crit.weight.value
        sw += w
        s += w * pts
        if prov.is_known:
            known += w
        rows.append(CriterionScore(key, value, eff, prov, pts, w))
    z = (s / sw if sw else 0.0) + z_delta
    return TrustScore(Z=max(0.0, min(10.0, z)), confidence=known / sw if sw else 0.0, criteria=tuple(rows))


def consequence(scn: Scenario, arch: Archetype) -> float:
    caps = scn.rubric.capabilities
    return max([0, *(caps[c].points for c in arch.capabilities)])


def intrinsic_risk(scn: Scenario, Z: float, K: float) -> float:
    m = scn.rubric.model
    return (10 - Z) * (m.risk_base.value + m.risk_k_slope.value * K)


def exposure_mode(arch: Archetype, device: Device) -> str:
    """Klucz ekspozycji: zigbee | cloud | vpn | none."""
    if arch.is_zigbee:
        return "zigbee"
    if arch.cloud == "only":
        return "cloud"
    return {"relay": "cloud", "vpn": "vpn", "none": "none"}.get(device.remote, "cloud")


def exposure(scn: Scenario, device: Device) -> float:
    return scn.rubric.model.exposure[exposure_mode(scn.arch(device), device)].value


def confidence_label(conf: float) -> str:
    return "wysoka" if conf >= 0.6 else "średnia" if conf >= 0.3 else "niska"
