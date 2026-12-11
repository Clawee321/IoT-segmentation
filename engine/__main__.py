"""CLI: python -m engine scenarios/dom7.yaml [--format md|csv|json|nft] [--lam 1.0] [--networks 3] [--verify]"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from . import ModelOptions, SchemaError, analyze, load_scenario, to_csv, to_json, to_markdown, to_nftables


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m engine", description="Segmentacja sieci smart home – analiza scenariusza.")
    ap.add_argument("scenario", type=Path, help="plik scenariusza YAML, np. scenarios/dom7.yaml")
    ap.add_argument("--format", "-f", choices=["md", "csv", "json", "nft"], default="md", help="format wyniku (domyślnie md)")
    ap.add_argument("--lam", type=float, help="waga tarcia λ (nadpisuje scenariusz)")
    ap.add_argument("--networks", type=int, help="liczba sieci IoT na routerze (nadpisuje scenariusz)")
    ap.add_argument("--verify", action="store_true", help="sprawdź przydział pełnym przeszukaniem")
    ap.add_argument("--sensitivity", action="store_true", help="policz wrażliwość przydziału na Z ± 1")
    ap.add_argument("--prototype-compat", action="store_true", help="wyłącz poprawki – zachowanie 1:1 z prototypem")
    ap.add_argument("--output", "-o", type=Path, help="zapisz wynik do pliku zamiast na ekran")
    args = ap.parse_args(argv)

    try:
        scn = load_scenario(args.scenario)
        if args.lam is not None or args.networks is not None:
            scn = scn.with_settings(lam=args.lam, iot_networks=args.networks)
        if args.prototype_compat:
            scn = scn.with_options(ModelOptions.prototype())
    except SchemaError as exc:
        print(exc, file=sys.stderr)
        return 2

    an = analyze(scn, with_sensitivity=args.sensitivity, with_verification=args.verify)
    text = {"md": to_markdown, "csv": to_csv, "json": to_json, "nft": to_nftables}[args.format](an)
    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
    else:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
        print(text)
    if args.format != "md" and an.warnings:
        for w in an.warnings:
            print(f"Ostrzeżenie: {w}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
