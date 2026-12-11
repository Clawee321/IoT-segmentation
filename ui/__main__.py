"""Uruchomienie interfejsu: python -m ui [--server.port 8501] [inne opcje `streamlit run`]

Domyślnie serwer nasłuchuje tylko lokalnie (127.0.0.1) i nie wysyła statystyk użycia Streamlit.
"""

from __future__ import annotations

import sys
from pathlib import Path

DEFAULTS = {"--server.address": "127.0.0.1", "--browser.gatherUsageStats": "false"}


def main(argv: list[str] | None = None) -> int:
    from streamlit.web import cli as stcli

    args = list(sys.argv[1:] if argv is None else argv)
    for opt, value in DEFAULTS.items():
        if not any(a == opt or a.startswith(opt + "=") for a in args):
            args += [opt, value]
    script = Path(__file__).with_name("streamlit_app.py")
    sys.argv = ["streamlit", "run", str(script), *args]
    return stcli.main()


if __name__ == "__main__":
    raise SystemExit(main())
