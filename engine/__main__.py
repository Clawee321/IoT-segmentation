"""CLI: python -m engine scenarios/dom_rodzinny.yaml [--format md|csv|json|nft] [--lam 1.0] [--networks 3] [--verify]
[--sensitivity] [--sweep PARAM|all|list|a,b [--values SPEC]]"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from . import ModelOptions, SchemaError, analyze, load_scenario, to_csv, to_json, to_markdown, to_nftables
from . import experiments as ex


def _sweep_text(scn, args) -> str:
    spec = args.sweep.strip()
    if spec == "list":
        if args.format != "md":
            raise SchemaError(["--sweep list: dostępny tylko format md"])
        return ex.parameters_to_markdown(scn)
    if spec == "all" or "," in spec:
        if args.values:
            raise SchemaError(["--values działa tylko z jednym parametrem (--sweep NAZWA)"])
        names = None if spec == "all" else [s.strip() for s in spec.split(",") if s.strip()]
        sm = ex.summary(scn, names)
        return {"md": ex.summary_to_markdown, "csv": ex.summary_to_csv, "json": ex.to_json}[args.format](sm)
    values = ex.parse_values(args.values) if args.values else None
    sw = ex.sweep(scn, spec, values)
    return {"md": ex.sweep_to_markdown, "csv": ex.sweep_to_csv, "json": ex.to_json}[args.format](sw)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m engine", description="Segmentacja sieci smart home – analiza scenariusza.")
    ap.add_argument("scenario", type=Path, help="plik scenariusza YAML, np. scenarios/dom_rodzinny.yaml")
    ap.add_argument("--format", "-f", choices=["md", "csv", "json", "nft"], default="md", help="format wyniku (domyślnie md)")
    ap.add_argument("--lam", type=float, help="waga tarcia λ (nadpisuje scenariusz)")
    ap.add_argument("--networks", type=int, help="liczba sieci IoT na routerze (nadpisuje scenariusz)")
    ap.add_argument("--verify", action="store_true", help="sprawdź przydział pełnym przeszukaniem")
    ap.add_argument("--sensitivity", action="store_true", help="policz wrażliwość przydziału na Z ± 1")
    ap.add_argument("--sweep", metavar="PARAM",
                    help="wrażliwość na współczynnik: nazwa parametru (przemiatanie), „all” albo lista „a,b” "
                         "(podsumowanie małych zaburzeń), „list” (dostępne parametry)")
    ap.add_argument("--values", metavar="SPEC",
                    help="wartości dla --sweep PARAM: lista „0.02,0.04” albo zakres „start:stop:krok”")
    ap.add_argument("--prototype-compat", action="store_true", help="wyłącz poprawki – zachowanie 1:1 z prototypem")
    ap.add_argument("--output", "-o", type=Path, help="zapisz wynik do pliku zamiast na ekran")
    args = ap.parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")

    try:
        scn = load_scenario(args.scenario)
        if args.lam is not None or args.networks is not None:
            scn = scn.with_settings(lam=args.lam, iot_networks=args.networks)
        if args.prototype_compat:
            scn = scn.with_options(ModelOptions.prototype())
        if args.sweep:
            if args.format == "nft":
                raise SchemaError(["--sweep: dostępne formaty md, csv, json"])
            if args.verify or args.sensitivity:
                raise SchemaError(["--sweep nie łączy się z --verify ani --sensitivity"])
            text = _sweep_text(scn, args)
        else:
            if args.values:
                raise SchemaError(["--values wymaga --sweep PARAM"])
            an = analyze(scn, with_sensitivity=args.sensitivity, with_verification=args.verify)
            text = {"md": to_markdown, "csv": to_csv, "json": to_json, "nft": to_nftables}[args.format](an)
    except SchemaError as exc:
        print(exc, file=sys.stderr)
        return 2

    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
    else:
        print(text)
    if not args.sweep and args.format != "md" and scn.warnings:
        for w in scn.warnings:
            print(f"Ostrzeżenie: {w}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
