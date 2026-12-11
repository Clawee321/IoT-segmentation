"""Testy frontendu (app/static/): serwowanie plików i kontrakt z API.

Frontend nie ma własnej logiki modelu – wyświetla pola odpowiedzi API. Testy pilnują, żeby:
- serwer udostępniał interfejs pod /ui/ (a / na niego przekierowywał),
- każda ścieżka /api/... użyta w app.js istniała w API,
- odpowiedzi API zawierały pola, które odczytuje frontend (zmiana API bez zmiany frontendu = błąd testu).
"""

from __future__ import annotations

import re

import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from app.api import STATIC_DIR, create_app  # noqa: E402

APP_JS = (STATIC_DIR / "app.js").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(create_app())


@pytest.fixture(scope="module")
def analysis(client) -> dict:
    r = client.post("/api/analyze", json={"scenario": {"extends": "dom7"}, "explain": True})
    assert r.status_code == 200, r.text
    return r.json()


def test_root_redirects_to_ui(client):
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/ui/"


def test_ui_files_served(client):
    r = client.get("/ui/")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert 'src="app.js"' in r.text and 'href="style.css"' in r.text
    js = client.get("/ui/app.js")
    assert js.status_code == 200 and "javascript" in js.headers["content-type"]
    css = client.get("/ui/style.css")
    assert css.status_code == 200 and css.headers["content-type"].startswith("text/css")


def test_ui_does_not_shadow_api(client):
    assert client.get("/api/health").json()["status"] == "ok"
    assert client.get("/docs").status_code == 200


def _route_patterns(app) -> list[re.Pattern]:
    out = []
    for route in app.routes:
        path = getattr(route, "path", "")
        if path.startswith("/api/"):
            out.append(re.compile("^" + re.sub(r"\{[^}]+\}", "[^/]+", path)))
    return out


def test_frontend_uses_only_existing_endpoints(client):
    """Literały '/api/...' w app.js (ścieżka bez zapytania; doklejany identyfikator → 'x')."""
    literals = set(re.findall(r"['`](/api/[^'`?$]*)", APP_JS))
    assert literals, "nie znaleziono wywołań API w app.js"
    patterns = _route_patterns(client.app)
    for lit in literals:
        path = lit + "x" if lit.endswith("/") else lit
        assert any(p.match(path) for p in patterns), f"app.js używa nieistniejącej ścieżki {lit}"


# pola odczytywane przez app.js – utrzymywać razem z frontendem
KPI_FIELDS = {"flat_risk", "risk", "exceptions", "reduction_pct", "blast_flat", "blast", "core_reach_flat",
              "core_reach", "iot_devices", "J"}
DEVICE_FIELDS = {"id", "zone", "core", "zigbee", "Z", "K", "E", "R", "I", "r", "confidence", "flows", "exceptions", "flat"}
EXPLAIN_FIELDS = {"label", "archetype", "room", "zone", "core", "confidence_label", "criteria", "Z", "K", "capabilities",
                  "E", "E_reason", "R", "I", "reachable", "core_paths", "r", "flows", "alternatives", "s1_gate",
                  "s1_blocked_by", "zone_inherited_from_hub"}
CRITERION_FIELDS = {"criterion", "value", "effective", "provenance", "points", "weight", "source", "refs",
                    "level_note", "attribute_note"}


def test_analysis_contract(analysis):
    assert KPI_FIELDS <= analysis["kpis"].keys()
    assert {"method", "combinations", "exceptions", "devices", "warnings", "explanations"} <= analysis.keys()
    for d in analysis["devices"]:
        if not d["core"]:
            assert DEVICE_FIELDS <= d.keys(), d["id"]
            assert {"r", "I"} <= d["flat"].keys()
    for e in analysis["exceptions"]:
        assert {"device", "flow", "direction", "port"} <= e.keys()
    for dev_id, x in analysis["explanations"].items():
        if x["core"]:
            assert {"label", "archetype", "room", "iot_with_core_reach"} <= x.keys(), dev_id
            continue
        assert EXPLAIN_FIELDS <= x.keys(), dev_id
        for c in x["criteria"]:
            assert CRITERION_FIELDS <= c.keys()
        for f in x["flows"]:
            assert f["status"] in {"dozwolony", "wyjątek", "radio"}
            assert f"'{f['status']}'" in APP_JS, f"frontend nie zna statusu przepływu {f['status']}"


def test_rubric_and_archetypes_contract(client):
    rub = client.get("/api/rubric").json()
    assert {"criteria", "capabilities", "s1_gate", "model", "zones", "zone_policy_source", "zone_policy_refs",
            "networks", "warnings"} <= rub.keys()
    m = rub["model"]
    for key in ("risk_base", "risk_k_slope", "impact_k_divisor", "impact_cap", "impact_core_bonus"):
        assert {"value", "source"} <= m[key].keys()
    assert {"cloud", "vpn", "none", "zigbee"} <= m["exposure"].keys()
    for z in rub["zones"].values():
        assert {"label", "vlan", "iot", "description", "allows"} <= z.keys()
        assert {"cloud", "upd", "cli"} <= z["allows"].keys()
    for c in rub["criteria"].values():
        assert c["worst"] in c["levels"]
    for a in client.get("/api/archetypes").json().values():
        assert {"key", "name", "connectivity", "cloud", "capabilities", "core", "hub", "local_control", "nas_capable",
                "core_client", "attributes"} <= a.keys()
        for at in a["attributes"].values():
            assert at["provenance"] in {"declared", "tested", "assumed", "unknown"}


def test_scenario_definition_roundtrip(client, analysis):
    """Frontend edytuje definicję z GET /api/scenarios/{id} i odsyła ją jako pełny scenariusz – wynik bez zmian."""
    raw = client.get("/api/scenarios/dom7").json()
    raw.pop("warnings")
    r = client.post("/api/analyze", json={"scenario": raw, "explain": True})
    assert r.status_code == 200, r.text
    assert r.json()["assignment"] == analysis["assignment"]
    assert r.json()["kpis"] == analysis["kpis"]


@pytest.mark.slow
def test_sweep_contract(client):
    sw = client.post("/api/sweep", json={"scenario": {"extends": "dom7"}, "param": "lambda", "values": [0, 0.5, 1, 2]}).json()
    assert {"param", "stable_interval", "points", "thresholds", "monotonicity_violations"} <= sw.keys()
    assert {"name", "label", "base"} <= sw["param"].keys()
    for p in sw["points"]:
        assert {"value", "J", "risk", "exceptions", "reduction_pct", "method", "moved"} <= p.keys()
    for t in sw["thresholds"]:
        assert {"lo", "hi", "moved"} <= t.keys()
    sm = client.post("/api/sweep/summary", json={"scenario": {"extends": "dom7"}, "params": ["lambda"]}).json()
    for row in sm["rows"]:
        assert {"param", "label", "group", "base", "first_step", "max_moved", "dJ_pct", "violations"} <= row.keys()
    params = client.get("/api/parameters").json()
    assert all({"name", "label", "group", "value", "mode", "lo", "hi"} <= p.keys() for p in params)
