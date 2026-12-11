"""Przydział stref regułami decyzyjnymi i ścieżki ataku (miara efektu segmentacji).

Reguły (pierwsza pasująca wygrywa; opis: docs/model.md §3):
  R0  zasób domowników (core)                     → C  Rdzeń
  R1  urządzenie Zigbee                           → strefa huba (brak adresu IP)
  R2  nie potrzebuje chmury (hybrid + vpn/none)   → S2 lokalne
  R3  potrzebuje chmury i Z ≥ próg                → S1 zaufane
  R4  potrzebuje chmury i Z < próg                → S3 kwarantanna
Hub: Z w R3/R4 = min(Z huba, Z jego urządzeń Zigbee) – najsłabsze ogniwo.
Strefa niedostępna przy danej liczbie sieci IoT: Z ≥ próg → S1, w przeciwnym razie S3.

Ścieżka ataku (docs/model.md §5): atakujący przejmuje słabe urządzenie IoT (Z < próg) i osiąga urządzenia
w tej samej strefie oraz Rdzeń, jeśli ktoś w strefie ma wyjątek do NAS. W płaskiej sieci osiąga wszystko.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping

from .fmt import f2, num
from .schema import Scenario
from .scoring import needs_cloud

CORE = "C"
FLAT = "F"        # płaska sieć (punkt odniesienia)
NO_HUB = "X"      # urządzenie Zigbee bez huba – izolowane radiowo

RULES = {
    "R0": "zasób domowników → Rdzeń",
    "R1": "Zigbee → strefa huba",
    "R2": "nie potrzebuje chmury → S2 lokalne",
    "R3": "potrzebuje chmury, Z ≥ próg → S1 zaufane",
    "R4": "potrzebuje chmury, Z < próg → S3 kwarantanna",
}


@dataclass(frozen=True)
class Assignment:
    zone: str
    rule: str                     # R0–R4
    reason: str                   # jedno zdanie do raportu i GUI
    z_used: float | None = None   # Z, które zdecydowało (dla huba: najsłabsze ogniwo)
    weakest: str | None = None    # hub: urządzenie Zigbee, które obniżyło Z
    fallback: bool = False        # strefa z reguły niedostępna przy danej liczbie sieci
    near_gate: bool = False       # o strefie zdecydowało Z bliskie progu


def hub_id(scn: Scenario) -> str | None:
    """Pierwszy hub w scenariuszu – urządzenia Zigbee dziedziczą jego strefę."""
    return next((d.id for d in scn.devices if scn.arch(d).hub), None)


def nas_id(scn: Scenario) -> str | None:
    """NAS w Rdzeniu (zasób z funkcją „data”) – cel wyjątków do NAS."""
    return next((d.id for d in scn.devices if scn.arch(d).core and "data" in scn.arch(d).capabilities), None)


def assign(scn: Scenario, Z: Mapping[str, float]) -> dict[str, Assignment]:
    """Strefa każdego urządzenia scenariusza z regułą i uzasadnieniem."""
    rub = scn.rubric
    gate, margin = rub.s1_gate.value, rub.near_gate_margin.value
    avail = scn.available_zones
    n_nets = scn.settings.iot_networks
    hub = hub_id(scn)
    zigbee = [d.id for d in scn.devices if scn.arch(d).is_zigbee]
    out: dict[str, Assignment] = {}

    for d in scn.devices:
        a = scn.arch(d)
        if a.core:
            out[d.id] = Assignment(CORE, "R0", "zasób domowników – cel ochrony, nie jest oceniany ani przenoszony")
            continue
        if a.is_zigbee:
            continue
        z, weakest = Z[d.id], None
        if d.id == hub and zigbee:
            low = min(zigbee, key=lambda i: Z[i])
            if Z[low] < z:
                z, weakest = Z[low], low
        z_txt = f"Z = {f2(z)}" + (f" (najsłabsze ogniwo: {weakest.replace('_', ' ')})" if weakest else "")
        if not needs_cloud(a, d):
            zone, rule = "S2", "R2"
            reason = "nie potrzebuje chmury (dostęp zdalny: " + ("VPN" if d.remote == "vpn" else "brak") + \
                     ") – strefa bez internetu poza aktualizacjami"
        elif z >= gate:
            zone, rule = "S1", "R3"
            reason = f"potrzebuje chmury, {z_txt} ≥ próg {num(gate)}"
        else:
            zone, rule = "S3", "R4"
            reason = f"potrzebuje chmury, {z_txt} < próg {num(gate)} – odcięte od sieci domowej"
        fallback = zone not in avail
        if fallback:
            new = "S1" if z >= gate and "S1" in avail else "S3"
            reason += f"; strefa {zone} niedostępna przy {n_nets} " + \
                      ("sieci" if n_nets == 1 else "sieciach") + f" IoT → {new} ({z_txt} " + \
                      ("≥" if z >= gate else "<") + f" próg {num(gate)})"
            zone = new
        decided_by_z = rule in ("R3", "R4") or fallback
        out[d.id] = Assignment(zone, rule, reason, z, weakest, fallback,
                               near_gate=decided_by_z and abs(z - gate) < margin)

    for i in zigbee:
        if hub is None:
            out[i] = Assignment(NO_HUB, "R1", "Zigbee bez huba w scenariuszu – urządzenie izolowane radiowo")
        else:
            out[i] = Assignment(out[hub].zone, "R1",
                                f"Zigbee bez adresu IP – ruch tylko przez hub ({hub.replace('_', ' ')}), dziedziczy jego strefę")
    return out


# ---------------------------------------------------------------------------
# Ścieżki ataku
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class AttackPaths:
    flat: bool
    pairs: tuple[tuple[str, str], ...]   # (słabe urządzenie, cenny cel IoT)
    core_reach: tuple[str, ...]          # słabe urządzenia z drogą do Rdzenia
    groups: dict[str, tuple[str, ...]]   # grupa osiągalności → urządzenia IoT

    def attackers_of(self, device_id: str) -> list[str]:
        return [a for a, t in self.pairs if t == device_id]

    def targets_of(self, device_id: str) -> list[str]:
        return [t for a, t in self.pairs if a == device_id]


def attack_paths(scn: Scenario, zones: Mapping[str, str], weak: set[str], valuable: set[str],
                 nas_users: set[str], *, flat: bool = False) -> AttackPaths:
    """Pary „słabe urządzenie → cenny cel” i słabe urządzenia z drogą do Rdzenia.

    Grupa osiągalności: strefa (urządzenia IP i Zigbee jej huba). W płaskiej sieci jedna grupa razem z Rdzeniem.
    Zigbee bez huba jest izolowane. Grupa osiąga Rdzeń przez wyjątek do NAS któregoś z członków.
    """
    has_nas = nas_id(scn) is not None
    has_core = any(scn.arch(d).core for d in scn.devices)
    groups: dict[str, list[str]] = {}
    for d in scn.devices:
        if scn.arch(d).core:
            continue
        z = zones[d.id]
        key = f"{NO_HUB}:{d.id}" if z == NO_HUB else (FLAT if flat else z)
        groups.setdefault(key, []).append(d.id)

    pairs: list[tuple[str, str]] = []
    core_reach: list[str] = []
    for key, members in groups.items():
        if key.startswith(NO_HUB):
            reaches_core = False
        elif flat:
            reaches_core = has_core
        else:
            reaches_core = has_nas and any(m in nas_users for m in members)
        for a in members:
            if a not in weak:
                continue
            pairs += [(a, t) for t in members if t != a and t in valuable]
            if reaches_core:
                core_reach.append(a)
    order = {d.id: i for i, d in enumerate(scn.devices)}
    pairs.sort(key=lambda p: (order[p[1]], order[p[0]]))
    core_reach.sort(key=order.__getitem__)
    return AttackPaths(flat, tuple(pairs), tuple(core_reach), {k: tuple(v) for k, v in groups.items()})
