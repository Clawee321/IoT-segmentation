"""Uruchomienie API: python -m app [--host 127.0.0.1] [--port 8000] [--reload]"""

from __future__ import annotations

import argparse


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m app", description="API segmentacji sieci smart home (FastAPI).")
    ap.add_argument("--host", default="127.0.0.1", help="adres nasłuchu (domyślnie tylko lokalnie)")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--reload", action="store_true", help="przeładowanie po zmianie kodu (tryb deweloperski)")
    args = ap.parse_args(argv)
    import uvicorn

    uvicorn.run("app.api:app", host=args.host, port=args.port, reload=args.reload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
