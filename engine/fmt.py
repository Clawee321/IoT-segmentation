"""Formatowanie liczb po polsku (przecinek dziesiętny) i odmiana rzeczowników."""

from __future__ import annotations


def f0(x: float) -> str:
    return f"{x:.0f}"


def f2(x: float) -> str:
    return f"{x:.2f}".replace(".", ",")


def num(x: float) -> str:
    """Liczba bez zbędnych zer: 6 → „6”, 0.5 → „0,5”."""
    if float(x).is_integer():
        return str(int(x))
    return f"{x:g}".replace(".", ",")


def plural(n: int, one: str, few: str, many: str) -> str:
    if n == 1:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many
