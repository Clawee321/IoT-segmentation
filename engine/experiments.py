"""Eksperymenty wrażliwości i kalibracji: jak wynik zmienia się przy zmianie pojedynczego współczynnika.

Analiza „jeden parametr naraz” (OAT): zmieniamy jeden współczynnik rubryki albo ustawienie scenariusza,
resztę zostawiamy bez zmian i ponownie wyznaczamy przydział stref. Wynik mówi, w jakim zakresie przydział
jest stabilny, przy jakiej wartości się zmienia i jak zmieniają się J, ryzyko oraz liczba wyjątków.

Nazwy parametrów (`parameters(scn)`):
  weight.<kryterium>            waga kryterium osi Z
  points.<kryterium>.<poziom>   punkty poziomu skali kryterium
  capability.<funkcja>          punkty funkcji (oś K)
  s1_gate                       próg Z dla strefy S1
  risk_base, risk_k_slope       R = (10 − Z)·(risk_base + risk_k_slope·K)
  exposure.<tryb>               E dla trybu cloud | vpn | none | zigbee
  impact_k_divisor, impact_cap, impact_core_bonus   I = min(cap; ΣK/div + bonus·[Rdzeń])
  lambda                        waga tarcia λ (ustawienie scenariusza)

Oczekiwany kierunek zmiany optymalnego J przy wzroście parametru (`Param.direction`) wynika ze wzorów:
dla ustalonego przydziału J jest monotoniczne w tych parametrach, a zbiór dopuszczalnych przydziałów nie
zależy od nich (poza progiem S1 i punktami skal, które zmieniają go w tę samą stronę). Gwarancja dotyczy
optimum, więc sprawdzamy ją tylko dla wyników pełnego przeszukania.
Silnik jest deterministyczny – każdy punkt eksperymentu to zwykłe wywołanie `solve`.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field, replace
from typing import Any, Callable, Iterable

from .fmt import f1, f2
from .schema import Scenario, SchemaError
from .solver import EPS, solve

EXACT = "pełne przeszukanie"

# Zaburzenia w podsumowaniu (`summary`): po trzy kroki w każdą stronę, uporządkowane od najmniejszego.
REL_STEPS = (0.10, 0.25, 0.50)          # względne: ±10%, ±25%, ±50%
ABS_STEPS = (0.5, 1.0, 2.0)             # bezwzględne na skali 0–10: ±0,5, ±1, ±2 pkt
LAMBDA_STEPS = (0.25, 0.5, 1.0)         # λ: ±0,25, ±0,5, ±1

# Siatka domyślna dla przemiatania jednego parametru (`sweep`).
REL_GRID = tuple(k / 8 for k in range(2, 17))      # 0,25 … 2,0 × wartość bazowa
ABS_GRID = tuple(k / 2 for k in range(-6, 7))      # −3 … +3 pkt
LAMBDA_GRID = tuple(k / 4 for k in range(0, 17))   # λ = 0 … 4

GROUPS = ("ustawienia", "wagi kryteriów", "punkty skal", "punkty funkcji (K)", "próg S1", "współczynniki modelu")


# ---------------------------------------------------------------------------
# Parametry
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Param:
    name: str
    label: str
    group: str
    mode: str                     # "rel" – zaburzenia względne, "abs" – bezwzględne
    lo: float
    hi: float | None
    direction: int                # oczekiwany kierunek optymalnego J przy wzroście parametru: +1, −1, 0 (brak gwarancji)
    steps: tuple[float, ...]
    grid_spec: tuple[float, ...]
    get: Callable[[Scenario], float] = field(repr=False, compare=False)
    set: Callable[[Scenario, float], Scenario] = field(repr=False, compare=False)

    def value(self, scn: Scenario) -> float:
        return float(self.get(scn))

    def apply(self, scn: Scenario, value: float) -> Scenario:
        if value < self.lo - EPS or (self.hi is not None and value > self.hi + EPS):
            hi = "∞" if self.hi is None else _v(self.hi)
            raise SchemaError([f"{self.name}: wartość {_v(value)} poza zakresem [{_v(self.lo)}; {hi}]"])
        return self.set(scn, float(value))

    def _clip(self, values: Iterable[float], base: float) -> list[float]:
        out: list[float] = []
        for v in values:
            v = round(v, 10)
            if v < self.lo - EPS or (self.hi is not None and v > self.hi + EPS) or abs(v - base) < EPS:
                continue
            if all(abs(v - u) > EPS for u in out):
                out.append(v)
        return sorted(out)

    def perturbations(self, base: float) -> list[tuple[int, float]]:
        """Zaburzenia do podsumowania: (krok ze znakiem, wartość); krok ±1 = najmniejsza zmiana."""
        out = []
        for k, s in enumerate(self.steps, start=1):
            for sign in (-1, 1):
                v = base * (1 + sign * s) if self.mode == "rel" else base + sign * s
                if self._clip([v], base):
                    out.append((sign * k, round(v, 10)))
        return sorted(out, key=lambda kv: kv[1])

    def grid(self, base: float) -> list[float]:
        """Domyślna siatka wartości do przemiatania (z wartością bazową)."""
        if self.name == "lambda":
            vals = list(self.grid_spec)
        elif self.mode == "rel":
            vals = [base * f for f in self.grid_spec]
        else:
            vals = [base + d for d in self.grid_spec]
        return sorted(self._clip(vals, base) + [base])

    @property
    def tolerance(self) -> float:
        return 0.01


def _rub(scn: Scenario, **changes: Any) -> Scenario:
    return replace(scn, rubric=replace(scn.rubric, **changes))


def _model(scn: Scenario, **changes: Any) -> Scenario:
    return _rub(scn, model=replace(scn.rubric.model, **changes))


def _sv(s: Any, v: float) -> Any:
    """Sourced z nową wartością (źródło bez zmian – to eksperyment, nie nowa rubryka)."""
    return replace(s, value=v)


def parameters(scn: Scenario) -> dict[str, Param]:
    """Rejestr parametrów modelu, które można zmieniać w eksperymentach (kolejność = kolejność raportu)."""
    rub = scn.rubric
    out: dict[str, Param] = {}

    def add(name: str, label: str, group: str, mode: str, lo: float, hi: float | None, direction: int,
            get: Callable[[Scenario], float], set_: Callable[[Scenario, float], Scenario]) -> None:
        if mode == "rel":
            steps, grid = REL_STEPS, REL_GRID
        elif name == "lambda":
            steps, grid = LAMBDA_STEPS, LAMBDA_GRID
        else:
            steps, grid = ABS_STEPS, ABS_GRID
        out[name] = Param(name, label, group, mode, lo, hi, direction, steps, grid, get, set_)

    add("lambda", "waga tarcia λ", "ustawienia", "abs", 0, None, +1,
        lambda s: s.settings.lam, lambda s, v: s.with_settings(lam=v))

    for ck, c in rub.criteria.items():
        def get_w(s: Scenario, ck: str = ck) -> float:
            return s.rubric.criteria[ck].weight.value

        def set_w(s: Scenario, v: float, ck: str = ck) -> Scenario:
            crit = dict(s.rubric.criteria)
            crit[ck] = replace(crit[ck], weight=_sv(crit[ck].weight, v))
            return _rub(s, criteria=crit)

        add(f"weight.{ck}", f"waga: {c.label}", "wagi kryteriów", "rel", 0, None, 0, get_w, set_w)

    for ck, c in rub.criteria.items():
        for lk, lv in c.levels.items():
            def get_p(s: Scenario, ck: str = ck, lk: str = lk) -> float:
                return s.rubric.criteria[ck].levels[lk].points

            def set_p(s: Scenario, v: float, ck: str = ck, lk: str = lk) -> Scenario:
                crit = dict(s.rubric.criteria)
                levels = dict(crit[ck].levels)
                levels[lk] = replace(levels[lk], points=v)
                crit[ck] = replace(crit[ck], levels=levels)
                return _rub(s, criteria=crit)

            # Więcej punktów → wyższe Z (także dla „unknown”: najgorszy poziom nie może stracić punktów) → J* nie rośnie.
            add(f"points.{ck}.{lk}", f"punkty: {c.label} – {lv.label}", "punkty skal", "abs", 0, 10, -1,
                get_p, set_p)

    for kk, cap in rub.capabilities.items():
        def get_k(s: Scenario, kk: str = kk) -> float:
            return s.rubric.capabilities[kk].points

        def set_k(s: Scenario, v: float, kk: str = kk) -> Scenario:
            caps = dict(s.rubric.capabilities)
            caps[kk] = replace(caps[kk], points=v)
            return _rub(s, capabilities=caps)

        add(f"capability.{kk}", f"punkty funkcji: {cap.label}", "punkty funkcji (K)", "abs", 0, 10, +1,
            get_k, set_k)

    add("s1_gate", "próg Z dla S1", "próg S1", "abs", 0, 10, +1,
        lambda s: s.rubric.s1_gate.value, lambda s, v: _rub(s, s1_gate=_sv(s.rubric.s1_gate, v)))

    def model_param(key: str, label: str, lo: float, direction: int) -> None:
        add(key, label, "współczynniki modelu", "rel", lo, None, direction,
            lambda s: getattr(s.rubric.model, key).value,
            lambda s, v: _model(s, **{key: _sv(getattr(s.rubric.model, key), v)}))

    model_param("risk_base", "R: składnik stały (risk_base)", 0, +1)
    model_param("risk_k_slope", "R: nachylenie względem K (risk_k_slope)", 0, +1)
    for ek in rub.model.exposure:
        def get_e(s: Scenario, ek: str = ek) -> float:
            return s.rubric.model.exposure[ek].value

        def set_e(s: Scenario, v: float, ek: str = ek) -> Scenario:
            exp = dict(s.rubric.model.exposure)
            exp[ek] = _sv(exp[ek], v)
            return _model(s, exposure=exp)

        add(f"exposure.{ek}", f"E: {ek}", "współczynniki modelu", "rel", 0, None, +1, get_e, set_e)
    model_param("impact_k_divisor", "I: dzielnik ΣK (impact_k_divisor)", 1e-9, -1)
    model_param("impact_cap", "I: limit (impact_cap)", 0, +1)
    model_param("impact_core_bonus", "I: dodatek za Rdzeń (impact_core_bonus)", 0, +1)
    return out


def get_param(scn: Scenario, name: str) -> Param:
    params = parameters(scn)
    if name not in params:
        raise SchemaError([f"Nieznany parametr „{name}”. Dostępne: {', '.join(params)}"])
    return params[name]


# ---------------------------------------------------------------------------
# Pojedynczy punkt eksperymentu
# ---------------------------------------------------------------------------

Move = tuple[str, str, str]  # (urządzenie, strefa przed, strefa po)


@dataclass(frozen=True)
class Outcome:
    value: float
    J: float
    risk: float
    exceptions: int
    flat_risk: float
    method: str
    zones: dict[str, str]          # strefa każdego urządzenia IoT (Zigbee: strefa huba)
    moved: tuple[Move, ...] = ()   # zmiany względem punktu bazowego (bez zamian urządzeń zamiennych)

    @property
    def reduction_pct(self) -> float:
        return 100 * (1 - self.risk / self.flat_risk) if self.flat_risk else 0.0

    @property
    def exact(self) -> bool:
        return self.method == EXACT


def device_classes(scn: Scenario) -> dict[str, tuple[Any, ...]]:
    """Klasa urządzeń zamiennych: ten sam archetyp i konfiguracja egzemplarza.

    Pomieszczenie nie wpływa na model, więc zamiana stref dwóch urządzeń tej samej klasy daje to samo J –
    to tylko wybór między remisami, nie zmiana przydziału.
    """
    return {d.id: (d.archetype, d.remote, d.local, d.nas, tuple(sorted(d.overrides.items()))) for d in scn.devices}


def diff_zones(before: dict[str, str], after: dict[str, str],
               classes: dict[str, tuple[Any, ...]] | None = None) -> tuple[Move, ...]:
    """Urządzenia ze zmienioną strefą. Z `classes`: pomija klasy, w których liczba urządzeń w każdej strefie
    się nie zmieniła (zamiana miejscami urządzeń zamiennych)."""
    moved = [(i, before[i], after[i]) for i in before if after.get(i) != before[i]]
    if not classes:
        return tuple(moved)
    changed = set()
    for cls in {classes[i] for i, _, _ in moved}:
        members = [i for i in before if classes[i] == cls]
        if Counter(before[i] for i in members) != Counter(after[i] for i in members):
            changed.add(cls)
    return tuple(m for m in moved if classes[m[0]] in changed)


def run_point(scn: Scenario, value: float = float("nan"), base: dict[str, str] | None = None) -> Outcome:
    sol = solve(scn)
    ev = sol.evaluation
    zones = {i: ev.zone_of[i] for i in sol.problem.iot_order}
    return Outcome(
        value=value, J=ev.J, risk=ev.sr, exceptions=ev.sf, flat_risk=sol.flat.sr, method=sol.method,
        zones=zones, moved=diff_zones(base, zones, device_classes(scn)) if base is not None else (),
    )


# ---------------------------------------------------------------------------
# Przemiatanie jednego parametru
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Threshold:
    """Zmiana przydziału między dwiema wartościami parametru (doprecyzowana bisekcją do `Param.tolerance`)."""

    lo: float
    hi: float
    moved: tuple[Move, ...]        # zmiany przy przejściu od `lo` do `hi`

    @property
    def at(self) -> float:
        return (self.lo + self.hi) / 2


@dataclass
class Sweep:
    scenario: Scenario
    param: Param
    base_value: float
    points: list[Outcome]          # rosnąco po wartości, z punktem bazowym
    thresholds: list[Threshold]

    @property
    def baseline(self) -> Outcome:
        return next(o for o in self.points if abs(o.value - self.base_value) < EPS)

    def stable_interval(self) -> tuple[float, float]:
        """Najszerszy przedział badanych wartości wokół bazowej, w którym przydział się nie zmienia."""
        i = self.points.index(self.baseline)
        lo = hi = i
        while lo > 0 and not self.points[lo - 1].moved:
            lo -= 1
        while hi < len(self.points) - 1 and not self.points[hi + 1].moved:
            hi += 1
        return self.points[lo].value, self.points[hi].value

    def monotonicity_violations(self) -> list[tuple[Outcome, Outcome]]:
        """Pary sąsiednich punktów (oba z pełnego przeszukania), w których J zmienia się wbrew `direction`."""
        d = self.param.direction
        if not d:
            return []
        out = []
        for a, b in zip(self.points, self.points[1:]):
            if a.exact and b.exact and d * (b.J - a.J) < -1e-7:
                out.append((a, b))
        return out


def sweep(scn: Scenario, name: str, values: Iterable[float] | None = None, *, refine: bool = True) -> Sweep:
    """Przemiatanie parametru `name` po wartościach `values` (domyślnie siatka `Param.grid`).

    Przy `refine` progi zmiany przydziału między sąsiednimi wartościami są zawężane bisekcją.
    """
    param = get_param(scn, name)
    base_value = param.value(scn)
    vals = sorted({round(float(v), 10) for v in values} | {base_value}) if values is not None else param.grid(base_value)
    base = run_point(scn, base_value)
    points = []
    for v in vals:
        points.append(base if abs(v - base_value) < EPS else run_point(param.apply(scn, v), v, base.zones))
    classes = device_classes(scn)
    thresholds: list[Threshold] = []
    for a, b in zip(points, points[1:]):
        if not diff_zones(a.zones, b.zones, classes):
            continue
        lo, hi, zlo, zhi = a.value, b.value, a.zones, b.zones
        if refine:
            while hi - lo > param.tolerance:
                mid = (lo + hi) / 2
                zm = run_point(param.apply(scn, mid), mid).zones
                if not diff_zones(zlo, zm, classes):
                    lo = mid
                else:
                    hi, zhi = mid, zm
        thresholds.append(Threshold(lo, hi, diff_zones(zlo, zhi, classes)))
    return Sweep(scn, param, base_value, points, thresholds)


# ---------------------------------------------------------------------------
# Podsumowanie: wszystkie parametry, małe zaburzenia
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SummaryRow:
    param: Param
    base: float
    outcomes: tuple[tuple[int, Outcome], ...]   # (krok ze znakiem, wynik), rosnąco po wartości

    def _first_change(self, sign: int) -> tuple[int, Outcome] | None:
        side = sorted((kv for kv in self.outcomes if kv[0] * sign > 0), key=lambda kv: abs(kv[0]))
        return next((kv for kv in side if kv[1].moved), None)

    @property
    def change_below(self) -> tuple[int, Outcome] | None:
        return self._first_change(-1)

    @property
    def change_above(self) -> tuple[int, Outcome] | None:
        return self._first_change(+1)

    @property
    def first_step(self) -> int | None:
        """Najmniejszy krok (1–3), przy którym przydział się zmienia; None – stabilny w całym zakresie."""
        steps = [abs(c[0]) for c in (self.change_below, self.change_above) if c]
        return min(steps) if steps else None

    @property
    def max_moved(self) -> int:
        return max((len(o.moved) for _, o in self.outcomes), default=0)

    def dj_pct(self, J0: float) -> tuple[float, float]:
        if not self.outcomes or not J0:
            return 0.0, 0.0
        d = [100 * (o.J - J0) / J0 for _, o in self.outcomes]
        return min(d), max(d)

    def violations(self, baseline: Outcome) -> int:
        """Pary sąsiednich wartości (z bazową), w których optymalne J zmienia się wbrew `direction`."""
        d = self.param.direction
        if not d:
            return 0
        seq = sorted([o for _, o in self.outcomes] + [replace(baseline, value=self.base)], key=lambda o: o.value)
        return sum(1 for a, b in zip(seq, seq[1:]) if a.exact and b.exact and d * (b.J - a.J) < -1e-7)


@dataclass
class Summary:
    scenario: Scenario
    baseline: Outcome
    rows: list[SummaryRow]

    def ranked(self) -> list[SummaryRow]:
        """Najpierw parametry zmieniające przydział (od najmniejszego kroku), potem wg największego |ΔJ|."""
        J0 = self.baseline.J

        def key(r: SummaryRow) -> tuple[int, float]:
            lo, hi = r.dj_pct(J0)
            return (r.first_step or 9, -max(abs(lo), abs(hi)))

        return sorted(self.rows, key=key)


def summary(scn: Scenario, names: Iterable[str] | None = None) -> Summary:
    """Analiza OAT wszystkich (albo wybranych) parametrów przy małych zaburzeniach (`Param.steps`)."""
    params = parameters(scn)
    names = list(names) if names is not None else list(params)
    for n in names:
        if n not in params:
            raise SchemaError([f"Nieznany parametr „{n}”. Dostępne: {', '.join(params)}"])
    baseline = run_point(scn)
    rows = []
    for n in names:
        p = params[n]
        base = p.value(scn)
        outs = tuple((k, run_point(p.apply(scn, v), v, baseline.zones)) for k, v in p.perturbations(base))
        rows.append(SummaryRow(p, base, outs))
    return Summary(scn, replace(baseline, value=float("nan")), rows)


# ---------------------------------------------------------------------------
# Eksport wyników
# ---------------------------------------------------------------------------


def _v(x: float) -> str:
    """Wartość parametru: do 4 cyfr znaczących, przecinek dziesiętny."""
    s = f"{x:.4g}"
    return s.replace(".", ",")


def _label(i: str) -> str:
    return i.replace("_", " ")


def _moves(moved: Iterable[Move]) -> str:
    return ", ".join(f"{_label(i)} {a} → {b}" for i, a, b in moved)


def _direction_text(d: int) -> str:
    return {1: "nie maleje", -1: "nie rośnie", 0: "brak gwarancji"}[d]


def _header(scn: Scenario) -> str:
    s = scn.settings
    return (f"Scenariusz: {scn.name}. Ustawienia: λ = {f1(s.lam)}, sieci IoT: {s.iot_networks}, "
            f"urządzeń: {len(scn.devices)}.")


def _step_text(p: Param, k: int) -> str:
    s = p.steps[abs(k) - 1]
    sign = "+" if k > 0 else "−"
    return f"{sign}{round(s * 100)}%" if p.mode == "rel" else f"{sign}{_v(s)}"


def sweep_to_markdown(sw: Sweep) -> str:
    p, b = sw.param, sw.baseline
    lo, hi = sw.stable_interval()
    rows = []
    for o in sw.points:
        mark = " **(bazowa)**" if o is b else ""
        rows.append(
            f"| {_v(o.value)}{mark} | {f2(o.J)} | {f1(o.risk)} | {o.exceptions} | {round(o.reduction_pct)}% | "
            f"{len(o.moved) or '–'} | {o.method} |"
        )
    lines = [
        f"# Wrażliwość: {p.label} (`{p.name}`)", "",
        _header(sw.scenario), "",
        f"- Wartość bazowa: {_v(sw.base_value)}; grupa: {p.group}.",
        f"- Oczekiwany kierunek optymalnego J przy wzroście parametru: {_direction_text(p.direction)}.",
        f"- Przydział bez zmian dla badanych wartości od {_v(lo)} do {_v(hi)}.", "",
        "| wartość | J | ryzyko | wyjątki | redukcja vs płaska | zmienione strefy | metoda |",
        "|---:|---:|---:|---:|---:|---:|---|",
        *rows, "",
        "## Progi zmiany przydziału", "",
    ]
    if sw.thresholds:
        lines += [f"- {_v(t.lo)} → {_v(t.hi)}: {_moves(t.moved)}" for t in sw.thresholds]
    else:
        lines.append("Brak – przydział jest taki sam dla wszystkich badanych wartości.")
    viol = sw.monotonicity_violations()
    if viol:
        lines += ["", "## Naruszenia oczekiwanej monotoniczności", ""]
        lines += [f"- {_v(a.value)} → {_v(b.value)}: J {f2(a.J)} → {f2(b.J)}" for a, b in viol]
    return "\n".join(lines)


def sweep_to_dict(sw: Sweep) -> dict[str, Any]:
    lo, hi = sw.stable_interval()
    return {
        "scenario": sw.scenario.name,
        "settings": {"lambda": sw.scenario.settings.lam, "iot_networks": sw.scenario.settings.iot_networks},
        "param": {"name": sw.param.name, "label": sw.param.label, "group": sw.param.group,
                  "direction": sw.param.direction, "base": sw.base_value},
        "stable_interval": [lo, hi],
        "points": [_outcome_dict(o) for o in sw.points],
        "thresholds": [{"lo": t.lo, "hi": t.hi, "moved": [list(m) for m in t.moved]} for t in sw.thresholds],
        "monotonicity_violations": [[a.value, b.value] for a, b in sw.monotonicity_violations()],
    }


def _outcome_dict(o: Outcome) -> dict[str, Any]:
    return {"value": None if o.value != o.value else o.value, "J": o.J, "risk": o.risk, "exceptions": o.exceptions,
            "reduction_pct": o.reduction_pct, "method": o.method, "zones": dict(o.zones),
            "moved": [list(m) for m in o.moved]}


def sweep_to_csv(sw: Sweep) -> str:
    devs = list(sw.baseline.zones)
    lines = [";".join(["parametr", "wartosc", "bazowa", "J", "ryzyko", "wyjatki", "redukcja_proc", "zmienione",
                       "metoda", *devs])]
    for o in sw.points:
        lines.append(";".join([
            sw.param.name, f"{o.value:.6g}", "1" if o is sw.baseline else "0", f"{o.J:.4f}", f"{o.risk:.4f}",
            str(o.exceptions), f"{o.reduction_pct:.2f}", str(len(o.moved)), o.method,
            *(o.zones[i] for i in devs),
        ]))
    return "\n".join(lines)


def summary_to_markdown(sm: Summary) -> str:
    b, J0 = sm.baseline, sm.baseline.J

    def change(p: Param, c: tuple[int, Outcome] | None) -> str:
        if c is None:
            return "–"
        k, o = c
        return f"{_v(o.value)} ({_step_text(p, k)}): {len(o.moved)}"

    rows = []
    for r in sm.ranked():
        lo, hi = r.dj_pct(J0)
        rows.append(
            f"| `{r.param.name}` | {r.param.group} | {_v(r.base)} | {change(r.param, r.change_below)} | "
            f"{change(r.param, r.change_above)} | {r.max_moved or '–'} | {_pct(lo)} … {_pct(hi)} |"
        )
    changing = [r for r in sm.ranked() if r.first_step]
    details = []
    for r in changing:
        for c in (r.change_below, r.change_above):
            if c:
                details.append(f"- `{r.param.name}` = {_v(c[1].value)}: {_moves(c[1].moved)}")
    viol = [(r, r.violations(b)) for r in sm.rows if r.violations(b)]
    stable = [r for r in sm.rows if not r.first_step]
    lines = [
        "# Wrażliwość przydziału na współczynniki modelu", "",
        _header(sm.scenario), "",
        f"Punkt bazowy: J = {f2(b.J)}, ryzyko {f1(b.risk)} (płaska sieć {f1(b.flat_risk)}), "
        f"wyjątki {b.exceptions}, metoda: {b.method}.", "",
        "Metoda: jeden parametr naraz. Zaburzenia względne ±10%, ±25%, ±50% (wagi, współczynniki modelu), "
        "bezwzględne ±0,5, ±1, ±2 pkt (punkty skal i funkcji, próg S1) oraz λ ± 0,25, ±0,5, ±1; "
        "wartości spoza dopuszczalnego zakresu pominięto. Kolumny „zmiana” podają najbliższą badaną wartość, "
        "przy której zmienia się strefa co najmniej jednego urządzenia, i liczbę takich urządzeń.", "",
        f"Parametry zmieniające przydział: {len(changing)} z {len(sm.rows)}.", "",
        "| parametr | grupa | bazowa | zmiana poniżej | zmiana powyżej | maks. zmienionych stref | ΔJ |",
        "|---|---|---:|---|---|---:|---|",
        *rows, "",
        "## Zmiany przydziału przy najmniejszym zaburzeniu, które go zmienia", "",
        *(details or ["Brak – przydział jest stabilny dla wszystkich badanych zaburzeń."]), "",
        "## Monotoniczność", "",
    ]
    if viol:
        lines += [f"- `{r.param.name}`: {n} naruszeń oczekiwanego kierunku J ({_direction_text(r.param.direction)})"
                  for r, n in viol]
    else:
        lines.append("Optymalne J zmienia się zgodnie z oczekiwanym kierunkiem dla wszystkich parametrów "
                     "(sprawdzane tylko dla wyników pełnego przeszukania).")
    if stable:
        lines += ["", "## Parametry bez wpływu na przydział w badanym zakresie", "",
                  ", ".join(f"`{r.param.name}`" for r in stable)]
    return "\n".join(lines)


def _pct(x: float) -> str:
    return ("+" if x > 0.005 else "−" if x < -0.005 else "") + f1(abs(x)) + "%"


def summary_to_dict(sm: Summary) -> dict[str, Any]:
    J0 = sm.baseline.J
    rows = []
    for r in sm.ranked():
        lo, hi = r.dj_pct(J0)
        rows.append({
            "param": r.param.name, "label": r.param.label, "group": r.param.group, "base": r.base,
            "direction": r.param.direction, "first_step": r.first_step, "max_moved": r.max_moved,
            "dJ_pct": [lo, hi], "violations": r.violations(sm.baseline),
            "outcomes": [{"step": k, **_outcome_dict(o)} for k, o in r.outcomes],
        })
    return {
        "scenario": sm.scenario.name,
        "settings": {"lambda": sm.scenario.settings.lam, "iot_networks": sm.scenario.settings.iot_networks},
        "baseline": _outcome_dict(sm.baseline),
        "rows": rows,
    }


def summary_to_csv(sm: Summary) -> str:
    lines = ["parametr;grupa;bazowa;krok;wartosc;J;dJ_proc;ryzyko;wyjatki;zmienione;metoda;zmiany"]
    J0 = sm.baseline.J
    for r in sm.rows:
        for k, o in r.outcomes:
            dj = 100 * (o.J - J0) / J0 if J0 else 0.0
            lines.append(";".join([
                r.param.name, r.param.group, f"{r.base:.6g}", str(k), f"{o.value:.6g}", f"{o.J:.4f}", f"{dj:.2f}",
                f"{o.risk:.4f}", str(o.exceptions), str(len(o.moved)), o.method,
                " ".join(f"{i}:{a}>{b}" for i, a, b in o.moved),
            ]))
    return "\n".join(lines)


def parameters_to_markdown(scn: Scenario) -> str:
    lines = ["| parametr | opis | grupa | wartość | oczekiwany kierunek J |", "|---|---|---|---:|---|"]
    for p in parameters(scn).values():
        lines.append(f"| `{p.name}` | {p.label} | {p.group} | {_v(p.value(scn))} | {_direction_text(p.direction)} |")
    return "\n".join(lines)


def to_json(obj: Sweep | Summary) -> str:
    d = sweep_to_dict(obj) if isinstance(obj, Sweep) else summary_to_dict(obj)
    return json.dumps(d, ensure_ascii=False, indent=1)


def parse_values(spec: str) -> list[float]:
    """„0,02;0,04” albo „0.02,0.04” – lista; „start:stop:krok” – zakres z końcami."""
    spec = spec.strip()
    try:
        if ":" in spec:
            parts = [float(x.replace(",", ".")) for x in spec.split(":")]
            if len(parts) != 3 or parts[2] <= 0 or parts[1] < parts[0]:
                raise ValueError
            start, stop, step = parts
            n = int(round((stop - start) / step))
            return [round(start + k * step, 10) for k in range(n + 1) if start + k * step <= stop + EPS]
        sep = ";" if ";" in spec else ","
        return [float(x.strip().replace(",", ".")) for x in spec.split(sep) if x.strip()]
    except ValueError:
        raise SchemaError([f"--values: niepoprawna specyfikacja „{spec}” (lista „0.1,0.2” albo zakres „0.1:1:0.1”)"]) from None


__all__ = [
    "Param", "Outcome", "Threshold", "Sweep", "SummaryRow", "Summary",
    "parameters", "get_param", "run_point", "sweep", "summary", "parse_values",
    "sweep_to_markdown", "sweep_to_csv", "sweep_to_dict", "summary_to_markdown", "summary_to_csv", "summary_to_dict",
    "parameters_to_markdown", "to_json",
]
