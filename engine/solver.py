"""Przydział stref: przeszukiwanie lokalne z wieloma startami, pełne przeszukanie, wrażliwość.

Deterministyczne: losowe starty używają generatora LCG (Park–Miller, mnożnik 16807) ze stałym ziarnem,
dokładnie jak prototyp – dzięki temu wyniki są porównywalne 1:1.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass
from typing import Callable, Mapping

from .evaluate import Evaluation, Problem, evaluate, objective, prepare
from .schema import Scenario

EPS = 1e-9
_MOD = 2147483647


class Lcg:
    def __init__(self, seed: int):
        self.seed = seed

    def __call__(self) -> float:
        self.seed = self.seed * 16807 % _MOD
        return self.seed / _MOD


def _J(p: Problem, asg: Mapping[str, str]) -> float:
    return objective(p, asg)


def local_search(p: Problem, asg: dict[str, str]) -> float:
    """Poprawia przydział w miejscu: pojedyncze przeniesienia i przeniesienia/zamiany całych grup."""
    cur = _J(p, asg)
    zs = p.zones
    for _ in range(p.scenario.rubric.model.options.local_search_passes):
        changed = False
        for i in p.movable:
            old = asg[i]
            best_z, best_j = old, cur
            for z in p.candidates[i]:
                if z == old:
                    continue
                asg[i] = z
                j = _J(p, asg)
                if j < best_j - EPS:
                    best_j, best_z = j, z
            asg[i] = best_z
            if best_z != old:
                changed = True
                cur = best_j
        for a in zs:
            for b in zs:
                if a == b:
                    continue
                for swap in (False, True):
                    mem = [i for i in p.movable if asg[i] == a and b in p.candidates[i]]
                    if not mem:
                        continue
                    oth = [i for i in p.movable if asg[i] == b and a in p.candidates[i]] if swap else []
                    for i in mem:
                        asg[i] = b
                    for i in oth:
                        asg[i] = a
                    j = _J(p, asg)
                    if j < cur - EPS:
                        cur = j
                        changed = True
                    else:
                        for i in mem:
                            asg[i] = a
                        for i in oth:
                            asg[i] = b
        if not changed:
            break
    return cur


def heuristic(p: Problem) -> tuple[dict[str, str], float]:
    """Przeszukiwanie lokalne z wieloma startami (kolejność startów jak w prototypie)."""
    opts = p.scenario.rubric.model.options
    zs = p.zones
    starts: list[Callable[[str], str]] = [lambda i: "S3" if "S3" in p.candidates[i] else p.candidates[i][-1]]
    for z in zs:
        if z != "S3":
            starts.append(lambda i, z=z: z if z in p.candidates[i] else p.candidates[i][-1])
    starts.append(lambda i: p.candidates[i][0])
    rnd = Lcg(opts.seed)
    for _ in range(opts.random_starts):
        starts.append(lambda i: p.candidates[i][int(rnd() * len(p.candidates[i]))])
    best: dict[str, str] | None = None
    best_j = float("inf")
    for start in starts:
        asg = {i: start(i) for i in p.movable}
        j = local_search(p, asg)
        if j < best_j - EPS:
            best_j, best = j, asg
    return (best or {}), best_j


def combinations(p: Problem) -> int:
    n = 1
    for i in p.movable:
        n *= len(p.candidates[i])
    return n


@dataclass
class ExhaustiveResult:
    N: int
    skipped: bool
    best_J: float | None = None
    best: dict[str, str] | None = None


def exhaustive(p: Problem, limit: int) -> ExhaustiveResult:
    """Pełne przeszukanie wszystkich kombinacji stref (kolejność wyliczania jak w prototypie)."""
    N = combinations(p)
    if N > limit:
        return ExhaustiveResult(N=N, skipped=True)
    best_j = float("inf")
    best: dict[str, str] | None = None
    # Kombinacja c ma cyfrę urządzenia k w systemie mieszanym, pierwsze urządzenie zmienia się najszybciej;
    # product() zmienia najszybciej ostatni element, więc wyliczamy po odwróconej liście urządzeń.
    rev = p.movable[::-1]
    for combo in itertools.product(*(p.candidates[i] for i in rev)):
        asg = dict(zip(rev, combo))
        j = _J(p, asg)
        if j < best_j - EPS:
            best_j, best = j, {i: asg[i] for i in p.movable}
    return ExhaustiveResult(N=N, skipped=False, best_J=best_j, best=best)


@dataclass
class Solution:
    problem: Problem
    assignment: dict[str, str]
    evaluation: Evaluation
    flat: Evaluation
    method: str            # "heurystyka" | "pełne przeszukanie"
    heuristic_J: float
    combinations: int


def solve(scn: Scenario, z_delta: Mapping[str, float] | None = None) -> Solution:
    p = prepare(scn, z_delta)
    asg, hj = heuristic(p)
    method = "heurystyka"
    N = combinations(p)
    limit = scn.rubric.model.options.exact_search_limit
    if limit and N <= limit:
        # Poprawka P5: gdy kombinacji jest niewiele, wynik jest dokładny, nie tylko lokalnie optymalny.
        x = exhaustive(p, limit)
        if x.best is not None and x.best_J is not None and x.best_J < hj - EPS:
            asg = x.best
        method = "pełne przeszukanie"
    return Solution(
        problem=p,
        assignment=asg,
        evaluation=evaluate(p, asg),
        flat=evaluate(p, asg, flat=True),
        method=method,
        heuristic_J=hj,
        combinations=N,
    )


def sensitivity(scn: Scenario, sol: Solution) -> dict[str, str]:
    """Czy strefa urządzenia zmienia się, gdy jego Z zmieni się o ±1."""
    out: dict[str, str] = {}
    for i in sol.problem.movable:
        z = sol.assignment[i]
        lo = solve(scn, {i: -1.0}).assignment[i]
        hi = solve(scn, {i: 1.0}).assignment[i]
        if lo == z and hi == z:
            out[i] = "stabilna"
        else:
            parts = []
            if lo != z:
                parts.append(f"Z−1 → {lo}")
            if hi != z:
                parts.append(f"Z+1 → {hi}")
            out[i] = ", ".join(parts)
    return out
