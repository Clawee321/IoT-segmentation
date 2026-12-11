"""CLI: python -m engine scenarios/dom_rodzinny.yaml [--format md|json|nft] [--networks 3] [-o plik]"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from . import SchemaError, analyze, load_scenario, to_json, to_markdown, to_nftables


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m engine", description="Segmentacja sieci smart home – analiza scenariusza.")
    ap.add_argument("scenario", type=Path, help="plik scenariusza YAML, np. scenarios/dom_rodzinny.yaml")
    ap.add_argument("--format", "-f", choices=["md", "json", "nft"], default="md", help="format wyniku (domyślnie md)")
    ap.add_argument("--networks", type=int, help="liczba sieci IoT na routerze (nadpisuje scenariusz)")
    ap.add_argument("--output", "-o", type=Path, help="zapisz wynik do pliku zamiast na ekran")
    args = ap.parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")

    try:
        scn = load_scenario(args.scenario).with_settings(iot_networks=args.networks)
        an = analyze(scn)
        text = {"md": to_markdown, "json": to_json, "nft": to_nftables}[args.format](an)
    except SchemaError as exc:
        print(exc, file=sys.stderr)
        return 2

    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
    else:
        print(text)
    if args.format != "md" and scn.warnings:
        for w in scn.warnings:
            print(f"Ostrzeżenie: {w}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
