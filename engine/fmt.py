"""Formatowanie liczb zgodne z prototypem (JavaScript: Math.round, toFixed) i odmiana po polsku."""

from __future__ import annotations

import math
from decimal import ROUND_HALF_DOWN, ROUND_HALF_UP, Decimal


def js_round(x: float) -> int:
    """Math.round: połówki w stronę +∞."""
    f = math.floor(x)
    return int(f + 1 if x - f >= 0.5 else f)


def js_to_fixed(x: float, digits: int) -> str:
    """Number.prototype.toFixed: dokładna wartość binarna, przy remisie większa liczba całkowita."""
    q = Decimal(1).scaleb(-digits)
    d = Decimal(x).quantize(q, rounding=ROUND_HALF_UP if x >= 0 else ROUND_HALF_DOWN)
    if d == 0:
        d = abs(d)
    return f"{d:.{digits}f}"


def f0(x: float) -> str:
    return str(js_round(x))


def f1(x: float) -> str:
    return js_to_fixed(js_round(x * 10) / 10, 1).replace(".", ",")


def f2(x: float) -> str:
    return js_to_fixed(x, 2).replace(".", ",")


def num(x: float) -> str:
    """Liczba jak String(x) w JS dla wartości całkowitych i prostych ułamków."""
    if isinstance(x, float) and x.is_integer():
        return str(int(x))
    return str(x)


def plural(n: int, one: str, few: str, many: str) -> str:
    if n == 1:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many
