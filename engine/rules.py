"""Przydział stref regułami decyzyjnymi i ścieżki ataku (miara efektu segmentacji).

Algorytm (docs/model.md §2–§6):
  1. klasyfikacja – urządzenie słabe: Z < próg albo niespełnione wymaganie obowiązkowe (blokada, `violates`);
  2. przydział – reguły R0–R7, pierwsza pasująca wygrywa; wejściem są ocena i profil przepływów (engine/flows.py):
       R0  zasób domowników (core)                         → C  Rdzeń
       R1  Zigbee, w domu jest hub                         → strefa huba (brak adresu IP)
       R2  Zigbee bez huba                                 → X  izolowane radiowo
       R3  blokada (hub: także w jego sieci Zigbee)        → S3 kwarantanna
       R4  Z < próg (hub: najsłabsze ogniwo)               → S3 kwarantanna
       R5  brak przepływu do chmury producenta             → S2 lokalne
       R6  przepływ do chmury                              → S1 zaufane
       R7  strefy z R5/R6 nie ma przy danej liczbie sieci  → najbliższa dostępna: S2 → S1 → S3
     Najpierw izolujemy słabe urządzenia (R3, R4), potem urządzenia godne zaufania rozdzielamy według potrzeby
     internetu (R5, R6) – zasada najmniejszych uprawnień. Słabe urządzenie trafia więc zawsze do S3.
  3. przepływy – reguły F1–F7 (engine/flows.py).

Ścieżka ataku (docs/model.md §6): atakujący przejmuje słabe urządzenie IoT i osiąga urządzenia w tej samej strefie
oraz Rdzeń, jeśli ktoś w strefie ma przyznany wyjątek do NAS. W płaskiej sieci osiąga wszystko. Reguły F2–F4
przyznają wyjątek do NAS tylko w strefie bez słabych urządzeń, więc po segmentacji słabe urządzenie nie ma drogi
do Rdzenia – ceną są odrzucone przepływy (utrata funkcji).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping

from .flows import FlowProfile
from .fmt import f2, num
from .schema import Scenario
from .scoring import Violation

CORE = "C"
FLAT = "F"        # płaska sieć (punkt odniesienia)
NO_HUB = "X"      # urządzenie Zigbee bez huba – izolowane radiowo

RULES = {
    "R0": "zasób domowników → Rdzeń",
    "R1": "Zigbee, w domu jest hub → strefa huba",
    "R2": "Zigbee bez huba → izolowane radiowo",
    "R3": "wymaganie obowiązkowe niespełnione → S3 kwarantanna",
    "R4": "Z < próg → S3 kwarantanna",
    "R5": "brak przepływu do chmury → S2 lokalne",
    "R6": "przepływ do chmury → S1 zaufane",
    "R7": "strefy z R5/R6 brak przy tej liczbie sieci → najbliższa dostępna",
}

FALLBACK = {"S2": ("S1", "S3"), "S1": ("S3",)}   # kolejność stref zapasowych reguły R7


@dataclass(frozen=True)
class Assignment:
    zone: str
    rule: str                        # R0–R7
    reason: str                      # jedno zdanie do raportu i GUI
    z_used: float | None = None      # Z, które zdecydowało (dla huba: najsłabsze ogniwo)
    weakest: str | None = None       # hub: urządzenie Zigbee, które zdecydowało o strefie (R3/R4)
    intended: str | None = None      # R7: strefa wskazana przez R5/R6, niedostępna przy danej liczbie sieci
    near_gate: bool = False          # o strefie zdecydowało Z bliskie progu
    blocked: tuple[str, ...] = ()    # R3: niespełnione wymagania obowiązkowe (opis)

    @property
    def fallback(self) -> bool:
        return self.intended is not None


def hub_id(scn: Scenario) -> str | None:
    """Pierwszy hub w scenariuszu – urządzenia Zigbee dziedziczą jego strefę."""
    return next((d.id for d in scn.devices if scn.arch(d).hub), None)


def nas_id(scn: Scenario) -> str | None:
    """NAS w Rdzeniu (zasób z funkcją „data”) – cel wyjątków do NAS."""
    return next((d.id for d in scn.devices if scn.arch(d).core and "data" in scn.arch(d).capabilities), None)


def _name(i: str) -> str:
    return i.replace("_", " ")


def assign(scn: Scenario, Z: Mapping[str, float], profiles: Mapping[str, FlowProfile],
           blocks: Mapping[str, tuple[Violation, ...]]) -> dict[str, Assignment]:
    """Strefa każdego urządzenia scenariusza z regułą i uzasadnieniem.

    `profiles` – profile przepływów, `blocks` – niespełnione wymagania obowiązkowe urządzeń IoT.
    """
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
        is_hub = d.id == hub and bool(zigbee)
        z, weakest = Z[d.id], None
        if is_hub:
            low = min(zigbee, key=lambda i: Z[i])
            if Z[low] < z:
                z, weakest = Z[low], low
        z_txt = f"Z = {f2(z)}" + (f" (najsłabsze ogniwo: {_name(weakest)})" if weakest else "")

        # R3 – blokada: własna albo (hub) w sieci Zigbee
        own = blocks.get(d.id, ())
        zb_blocked = [i for i in zigbee if blocks.get(i)] if is_hub else []
        if own or zb_blocked:
            if own:
                why = "; ".join(v.text(scn) for v in own)
                reason = f"wymaganie obowiązkowe EN 303 645 niespełnione – {why}"
                blocked, by = tuple(v.text(scn) for v in own), None
            else:
                by = zb_blocked[0]
                why = "; ".join(v.text(scn) for v in blocks[by])
                reason = (f"w sieci Zigbee huba {_name(by)} nie spełnia wymagania obowiązkowego EN 303 645 – {why}; "
                          f"hub dziedziczy blokadę najsłabszego ogniwa")
                blocked = tuple(v.text(scn) for v in blocks[by])
            out[d.id] = Assignment("S3", "R3", reason + " – kwarantanna niezależnie od Z", z, by, blocked=blocked)
            continue

        if z < gate:
            zone, rule = "S3", "R4"
            reason = f"{z_txt} < próg {num(gate)} – słabe urządzenie, kwarantanna"
        elif not profiles[d.id].internet:
            zone, rule = "S2", "R5"
            reason = (f"{z_txt} ≥ próg {num(gate)} i brak przepływu do chmury producenta (dostęp zdalny: "
                      + ("VPN" if d.remote == "vpn" else "brak") + ") – strefa bez internetu poza aktualizacjami")
        else:
            zone, rule = "S1", "R6"
            reason = f"{z_txt} ≥ próg {num(gate)} i przepływ do chmury producenta – strefa zaufana"
        intended = None
        if zone not in avail:
            intended = zone
            zone = next(z2 for z2 in FALLBACK[zone] if z2 in avail)
            reason += (f"; strefy {intended} ({rule}) nie ma przy {n_nets} "
                       + ("sieci" if n_nets == 1 else "sieciach") + f" IoT → najbliższa dostępna: {zone}")
            rule = "R7"
        out[d.id] = Assignment(zone, rule, reason, z, weakest, intended, near_gate=abs(z - gate) < margin)

    for i in zigbee:
        if hub is None:
            out[i] = Assignment(NO_HUB, "R2", "Zigbee bez huba w scenariuszu – urządzenie izolowane radiowo")
        else:
            out[i] = Assignment(out[hub].zone, "R1",
                                f"Zigbee bez adresu IP – ruch tylko przez hub ({_name(hub)}), dziedziczy jego strefę")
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
