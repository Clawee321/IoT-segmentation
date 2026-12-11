"""Ocena przydziału stref: ryzyko efektywne urządzeń, wyjątki przepływów i funkcja celu J.

I = min(cap; ΣK osiągalnych / div + bonus · [osiągalny Rdzeń])
R_efekt = R · E · (1 + I)
J = Σ R_efekt + λ · liczba wyjątków przepływów
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping

from .flows import Flow, is_exception, required_flows
from .graph import ReachGraph
from .schema import Scenario
from .scoring import TrustScore, consequence, exposure, intrinsic_risk, trust_score

CORE = "C"
FLAT = "F"
NO_HUB = "X"
TRUSTED_ZONE = "S1"


@dataclass(frozen=True)
class DeviceMetrics:
    Z: float
    K: float
    E: float
    R: float
    confidence: float
    core: bool
    zigbee: bool
    trust: TrustScore


@dataclass
class Problem:
    """Dane przygotowane do przeszukiwania (odpowiednik `prep` z prototypu)."""

    scenario: Scenario
    order: tuple[str, ...]
    metrics: dict[str, DeviceMetrics]
    flows: dict[str, tuple[Flow, ...]]
    hub: str | None
    nas: str | None
    movable: tuple[str, ...]
    candidates: dict[str, tuple[str, ...]]
    zones: tuple[str, ...]
    gate_blockers: dict[str, tuple[str, ...]]  # kto blokuje S1 dla urządzenia (poprawka P2)

    @property
    def lam(self) -> float:
        return self.scenario.settings.lam

    def exceptions(self, device_id: str, zone: str) -> tuple[Flow, ...]:
        """Przepływy urządzenia wymagające wyjątku w danej strefie (z pamięcią podręczną)."""
        key = (device_id, zone)
        ex = self._ex_cache.get(key)
        if ex is None:
            pol = self.scenario.rubric.zones[zone]
            ex = tuple(f for f in self.flows[device_id] if is_exception(f, pol))
            self._ex_cache[key] = ex
        return ex

    def __post_init__(self) -> None:
        self._ex_cache: dict[tuple[str, str], tuple[Flow, ...]] = {}
        # Stałe listy węzłów używane przy każdej ocenie przydziału.
        m = self.metrics
        self.core_ids = frozenset(i for i in self.order if m[i].core)
        self.ip_iot = tuple(i for i in self.order if not m[i].core and not m[i].zigbee)
        self.zigbee_ids = tuple(i for i in self.order if m[i].zigbee)
        self.flat_ip = tuple(i for i in self.order if not m[i].zigbee)
        self.nas_users = tuple(i for i in self.order if not m[i].core and any(f.type == "nas" for f in self.flows[i]))
        # Dane dla szybkiej funkcji celu (objective).
        self.iot_order = tuple(i for i in self.order if not m[i].core)
        self.zigbee_K = sum(m[i].K for i in self.zigbee_ids)
        self.exc_count = {
            (i, z): len(self.exceptions(i, z)) for i in self.iot_order for z in self.zones
        }
        # Krotki dla pętli funkcji celu: (K urządzenia IP) i (id, R·E, K, Zigbee, liczba wyjątków w strefie).
        self.ip_K = tuple((i, m[i].K) for i in self.ip_iot)
        self.terms = tuple(
            (i, m[i].R * m[i].E, m[i].K, m[i].zigbee, {z: self.exc_count[(i, z)] for z in self.zones})
            for i in self.iot_order
        )
        self.nas_K = m[self.nas].K if self.nas else 0.0


@dataclass(frozen=True)
class DeviceResult:
    zone: str
    I: float
    r: float
    n: int
    core_reach: bool
    exceptions: tuple[Flow, ...]


@dataclass
class Evaluation:
    per: dict[str, DeviceResult]       # tylko urządzenia spoza Rdzenia
    zone_of: dict[str, str]            # wszystkie urządzenia
    sr: float                          # Σ R_efekt
    sf: int                            # liczba wyjątków
    J: float
    flat: bool
    graph: ReachGraph

    def reach(self, device_id: str) -> frozenset[str]:
        """Urządzenia osiągalne z danego urządzenia (domknięcie grafu osiągalności)."""
        return self.graph.reach().get(device_id, frozenset())


def prepare(scn: Scenario, z_delta: Mapping[str, float] | None = None) -> Problem:
    z_delta = z_delta or {}
    order = tuple(d.id for d in scn.devices)
    metrics: dict[str, DeviceMetrics] = {}
    flows: dict[str, tuple[Flow, ...]] = {}
    for d in scn.devices:
        a = scn.arch(d)
        ts = trust_score(scn, d, z_delta.get(d.id, 0.0))
        K = consequence(scn, a)
        metrics[d.id] = DeviceMetrics(
            Z=ts.Z, K=K, E=exposure(scn, d), R=intrinsic_risk(scn, ts.Z, K), confidence=ts.confidence,
            core=a.core, zigbee=a.is_zigbee, trust=ts,
        )
        flows[d.id] = required_flows(scn, d)
    hub = next((d.id for d in scn.devices if scn.arch(d).hub), None)
    nas = next(
        (d.id for d in scn.devices if metrics[d.id].core and "data" in scn.arch(d).capabilities), None
    )
    zones = scn.available_zones
    gate = scn.rubric.s1_gate.value
    movable = tuple(i for i in order if not metrics[i].core and not metrics[i].zigbee)
    candidates: dict[str, tuple[str, ...]] = {}
    blockers: dict[str, tuple[str, ...]] = {}
    for i in movable:
        block = [i] if metrics[i].Z < gate else []
        if i == hub and scn.rubric.model.options.hub_gate_includes_zigbee:
            block += [z for z in order if metrics[z].zigbee and metrics[z].Z < gate]
        blockers[i] = tuple(block)
        candidates[i] = tuple(z for z in zones if z != TRUSTED_ZONE or not block)
    return Problem(scn, order, metrics, flows, hub, nas, movable, candidates, zones, blockers)


def zone_assignment(p: Problem, asg: Mapping[str, str], flat: bool = False) -> dict[str, str | None]:
    """Strefa każdego urządzenia: Rdzeń, przydział, strefa huba (Zigbee) albo None (Zigbee bez huba)."""
    zo: dict[str, str | None] = {}
    for i in p.order:
        m = p.metrics[i]
        if flat:
            zo[i] = FLAT
        elif m.core:
            zo[i] = CORE
        elif m.zigbee:
            zo[i] = asg[p.hub] if p.hub else None
        else:
            zo[i] = asg[i]
    return zo


def build_graph(p: Problem, zo: Mapping[str, str | None], flat: bool = False) -> ReachGraph:
    g = ReachGraph(nodes=list(p.order), sinks=set(p.core_ids))
    if flat:
        g.segments.append((FLAT, list(p.flat_ip)))
    else:
        by_zone: dict[str, list[str]] = {}
        for i in p.ip_iot:
            by_zone.setdefault(zo[i], []).append(i)  # type: ignore[arg-type]
        g.segments.extend(by_zone.items())
        if p.nas:
            g.sink_edges.extend((i, p.nas, "wyjątek do NAS") for i in p.nas_users)
    if p.hub:
        g.links.extend((i, p.hub, "Zigbee") for i in p.zigbee_ids)
    return g


def objective(p: Problem, asg: Mapping[str, str]) -> float:
    """Szybkie J dla przydziału (ścieżka gorąca solvera).

    Specjalizacja `evaluate` dla grafu stref: komponent = urządzenia IP strefy + urządzenia Zigbee,
    jeśli hub jest w tej strefie; ujście = NAS, jeśli ktoś w strefie ma wyjątek do NAS.
    Równość z `evaluate(...).J` sprawdza test tests/test_graph.py dla wszystkich przydziałów dom_rodzinny i dom_audyt.
    """
    model = p.scenario.rubric.model
    div, cap, bonus = model.impact_k_divisor.value, model.impact_cap.value, model.impact_core_bonus.value
    k_sum = dict.fromkeys(p.zones, 0.0)
    for i, K in p.ip_K:
        k_sum[asg[i]] += K
    hub_zone = asg[p.hub] if p.hub else None
    if hub_zone is not None:
        k_sum[hub_zone] += p.zigbee_K
    core_zones: set[str] = set()
    if p.nas:
        for i in p.nas_users:
            z = asg[i]
            if z not in core_zones:
                core_zones.add(z)
                k_sum[z] += p.nas_K
    sr = 0.0
    sf = 0
    for i, w, K, zigbee, exc in p.terms:
        z = hub_zone if zigbee else asg[i]
        if z is None:  # Zigbee bez huba
            sr += w * (1 + 0)
            continue
        I = min(cap, (k_sum[z] - K) / div + (bonus if z in core_zones else 0))
        sr += w * (1 + I)
        sf += exc[z]
    return sr + p.lam * sf


def evaluate(p: Problem, asg: Mapping[str, str], flat: bool = False) -> Evaluation:
    scn = p.scenario
    model = scn.rubric.model
    div, cap, bonus = model.impact_k_divisor.value, model.impact_cap.value, model.impact_core_bonus.value
    zo = zone_assignment(p, asg, flat)
    g = build_graph(p, zo, flat)
    index, comps = g.components()
    metrics = p.metrics
    # Agregaty komponentu: ΣK, liczność, czy zawiera zasób Rdzenia (osiągalność jest wspólna dla komponentu).
    agg = []
    for c in comps:
        nodes = c.members + c.sinks
        agg.append((
            sum(metrics[n].K for n in nodes),
            len(nodes),
            any(metrics[n].core for n in nodes),
        ))
    per: dict[str, DeviceResult] = {}
    sr = 0.0
    sf = 0
    zone_out: dict[str, str] = {}
    for i in p.order:
        m = metrics[i]
        z = zo[i]
        if m.core:
            zone_out[i] = z  # type: ignore[assignment]
            continue
        if z is None:
            z = NO_HUB
        zone_out[i] = z
        k_sum, count, core = agg[index[i]]
        k = k_sum - m.K
        I = min(cap, k / div + (bonus if core else 0))
        ex = () if flat or z == NO_HUB else p.exceptions(i, z)
        r = m.R * m.E * (1 + I)
        per[i] = DeviceResult(zone=z, I=I, r=r, n=count - 1, core_reach=core, exceptions=ex)
        sr += r
        sf += len(ex)
    return Evaluation(per=per, zone_of=zone_out, sr=sr, sf=sf, J=sr + p.lam * sf, flat=flat, graph=g)
