"""Testy frontendu (React, źródła w frontend/src/, zbudowany interfejs w app/static/): serwowanie i kontrakt z API.

Frontend nie ma własnej logiki modelu – wyświetla pola odpowiedzi API. Testy pilnują, żeby:
- serwer udostępniał zbudowany interfejs pod /ui/ (a / na niego przekierowywał),
- każda ścieżka /api/... użyta w źródłach frontendu istniała w API,
- każde pole wymagane (bez `?`) każdego interfejsu z frontend/src/api/types.ts występowało w prawdziwej
  odpowiedzi API (zmiana struktury odpowiedzi API bez zmiany types.ts = błąd testu),
- wartości wyliczeniowe (statusy przepływów, proweniencja) znane frontendowi pokrywały wartości z API.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from app.api import STATIC_DIR, create_app  # noqa: E402

from .conftest import REFERENCE  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FRONTEND_SRC = ROOT / "frontend" / "src"
TYPES_TS = FRONTEND_SRC / "api" / "types.ts"
SOURCES = {
    p.relative_to(FRONTEND_SRC).as_posix(): p.read_text(encoding="utf-8")
    for p in sorted(FRONTEND_SRC.rglob("*.ts*"))
    if not p.name.endswith((".test.ts", ".test.tsx"))
}


# ---------------------------------------------------------------------------
# Odczyt types.ts (interfejsy i typy wyliczeniowe)
# ---------------------------------------------------------------------------


def _strip_comments(src: str) -> str:
    # najpierw komentarze liniowe (mogą zawierać „/*”, np. scenarios/*.yaml), potem blokowe
    src = re.sub(r"(^|\s)//[^\n]*", r"\1", src, flags=re.M)
    return re.sub(r"/\*.*?\*/", "", src, flags=re.S)


def parse_interfaces(src: str) -> dict[str, dict[str, bool]]:
    """{interfejs: {pole: wymagane}}; pola interfejsów bazowych (`extends`) są dołączone."""
    src = _strip_comments(src)
    raw: dict[str, tuple[list[str], dict[str, bool]]] = {}
    for m in re.finditer(r"export interface (\w+)(?:\s+extends\s+([\w\s,]+?))?\s*\{", src):
        depth, j = 1, m.end()
        while depth:
            depth += {"{": 1, "}": -1}.get(src[j], 0)
            j += 1
        body = src[m.end():j - 1]
        assert "{" not in body, f"{m.group(1)}: zagnieżdżony typ obiektowy w types.ts – użyj osobnego interfejsu"
        fields = {f.group(1): f.group(2) is None for f in re.finditer(r"(?:^|;)\s*(\w+)(\?)?\s*:", body, re.M)}
        parents = [p.strip() for p in (m.group(2) or "").split(",") if p.strip()]
        raw[m.group(1)] = (parents, fields)

    def resolve(name: str) -> dict[str, bool]:
        parents, fields = raw[name]
        out: dict[str, bool] = {}
        for p in parents:
            out.update(resolve(p))
        out.update(fields)
        return out

    return {name: resolve(name) for name in raw}


def parse_union(src: str, name: str) -> set[str]:
    m = re.search(rf"export type {name} = ([^;]+);", src)
    assert m, f"brak typu {name} w types.ts"
    return set(re.findall(r"'([^']+)'", m.group(1)))


TYPES_SRC = TYPES_TS.read_text(encoding="utf-8")
INTERFACES = parse_interfaces(TYPES_SRC)


class Contract:
    """Zbiera próbki odpowiedzi API dla interfejsów i sprawdza pola wymagane."""

    def __init__(self) -> None:
        self.checked: set[str] = set()

    def check(self, iface: str, objs: Any) -> None:
        assert iface in INTERFACES, f"types.ts nie ma interfejsu {iface}"
        objs = objs if isinstance(objs, list) else [objs]
        assert objs, f"brak próbek odpowiedzi API dla {iface}"
        required = {k for k, req in INTERFACES[iface].items() if req}
        for o in objs:
            assert isinstance(o, dict), f"{iface}: oczekiwano obiektu, jest {type(o).__name__}"
            missing = required - o.keys()
            assert not missing, f"{iface}: odpowiedź API nie ma pól {sorted(missing)} (types.ts)"
        self.checked.add(iface)


# ---------------------------------------------------------------------------
# Serwowanie
# ---------------------------------------------------------------------------


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(create_app())


@pytest.fixture(scope="module")
def analysis(client) -> dict:
    r = client.post("/api/analyze", json={"scenario": {"extends": REFERENCE}, "explain": True})
    assert r.status_code == 200, r.text
    return r.json()


def test_root_redirects_to_ui(client):
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/ui/"


def test_ui_build_served(client):
    """Zbudowany interfejs (npm run build w frontend/) – index.html i pliki, do których się odwołuje."""
    assert (STATIC_DIR / "index.html").is_file(), "brak app/static/index.html – zbuduj frontend: cd frontend && npm run build"
    r = client.get("/ui/")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    scripts = re.findall(r'<script[^>]+src="(/ui/assets/[^"]+\.js)"', r.text)
    styles = re.findall(r'<link[^>]+href="(/ui/assets/[^"]+\.css)"', r.text)
    assert scripts and styles, "index.html nie odwołuje się do zbudowanych plików /ui/assets/"
    for path in scripts:
        js = client.get(path)
        assert js.status_code == 200 and "javascript" in js.headers["content-type"], path
    for path in styles:
        css = client.get(path)
        assert css.status_code == 200 and css.headers["content-type"].startswith("text/css"), path
    remote = re.findall(r'(?:src|href)="(https?://[^"]+)"', r.text)
    assert not remote, f"interfejs nie może ładować zasobów z sieci (CDN): {remote}"


def test_ui_does_not_shadow_api(client):
    assert client.get("/api/health").json()["status"] == "ok"
    assert client.get("/docs").status_code == 200


# ---------------------------------------------------------------------------
# Ścieżki API używane przez frontend
# ---------------------------------------------------------------------------


def _route_patterns(app) -> list[re.Pattern]:
    out = []
    for route in app.routes:
        path = getattr(route, "path", "")
        if path.startswith("/api/"):
            out.append(re.compile("^" + re.sub(r"\{[^}]+\}", "[^/]+", path)))
    return out


def test_frontend_uses_only_existing_endpoints(client):
    """Literały '/api/...' w źródłach frontendu (ścieżka bez zapytania; doklejany identyfikator → 'x')."""
    literals = {
        (name, lit)
        for name, src in SOURCES.items()
        for lit in re.findall(r"['`](/api/[^'`?$]*)", src)
    }
    assert literals, "nie znaleziono wywołań API w źródłach frontendu"
    assert {n for n, _ in literals} == {"api/client.ts"}, "wywołania API trzymaj w frontend/src/api/client.ts"
    patterns = _route_patterns(client.app)
    for name, lit in literals:
        path = lit + "x" if lit.endswith("/") else lit
        assert any(p.match(path) for p in patterns), f"{name} używa nieistniejącej ścieżki {lit}"


# ---------------------------------------------------------------------------
# Kontrakt pól: types.ts ↔ odpowiedzi API
# ---------------------------------------------------------------------------

# interfejsy sprawdzane tylko w teście z oznaczeniem slow (eksperymenty)
SLOW_INTERFACES = {"SweepResult", "SweepParam", "SweepPoint", "SweepThreshold", "SummaryResult", "SummaryRow"}


def test_types_contract(client, analysis):
    c = Contract()

    # analiza
    c.check("AnalysisResult", analysis)
    c.check("Kpis", analysis["kpis"])
    c.check("DeviceResult", analysis["devices"])
    iot = [d for d in analysis["devices"] if not d["core"]]
    for d in iot:   # pola opcjonalne w types.ts (brak dla zasobów Rdzenia), ale obecne dla urządzeń IoT
        assert {"I", "r", "exceptions", "flat"} <= d.keys(), d["id"]
    c.check("Flow", [f for d in analysis["devices"] for f in d["flows"]])
    c.check("FlatResult", [d["flat"] for d in iot])
    c.check("FlowException", analysis["exceptions"])
    expl = analysis["explanations"]
    assert expl.keys() == {d["id"] for d in analysis["devices"]}
    c.check("CoreExplanation", [x for x in expl.values() if x["core"]])
    dev_expl = [x for x in expl.values() if not x["core"]]
    c.check("DeviceExplanation", dev_expl)
    c.check("CriterionExplained", [k for x in dev_expl for k in x["criteria"]])
    c.check("FlowExplained", [f for x in dev_expl for f in x["flows"]])
    c.check("ZoneAlternative", [a for x in dev_expl for a in x["alternatives"]])

    deep = client.post("/api/analyze", json={"scenario": {"extends": REFERENCE}, "verify": True, "sensitivity": True}).json()
    c.check("Verification", deep["verification"])
    assert any("sensitivity" in d for d in deep["devices"])

    # rubryka i archetypy
    rub = client.get("/api/rubric").json()
    c.check("Rubric", rub)
    c.check("Criterion", list(rub["criteria"].values()))
    c.check("RubricLevel", [lv for cr in rub["criteria"].values() for lv in cr["levels"].values()])
    m = rub["model"]
    c.check("ModelCoefficients", m)
    c.check("Exposure", m["exposure"])
    c.check("Sourced", [rub["s1_gate"], *(m[k] for k in ("risk_base", "risk_k_slope", "impact_k_divisor", "impact_cap",
                                                          "impact_core_bonus")), *m["exposure"].values(),
                        *(cr["weight"] for cr in rub["criteria"].values())])
    c.check("Capability", list(rub["capabilities"].values()))
    c.check("Zone", list(rub["zones"].values()))
    c.check("ZonePolicy", [z["allows"] for z in rub["zones"].values()])
    for cr in rub["criteria"].values():
        assert cr["worst"] in cr["levels"]
    arch = client.get("/api/archetypes").json()
    c.check("Archetype", list(arch.values()))
    c.check("ArchetypeAttribute", [at for a in arch.values() for at in a["attributes"].values()])

    # scenariusze
    c.check("ScenarioInfo", client.get("/api/scenarios").json())
    definition = client.get(f"/api/scenarios/{REFERENCE}").json()
    c.check("ScenarioDefinition", definition)
    c.check("ScenarioConfig", definition)
    c.check("ScenarioSettings", definition["settings"])
    c.check("DeviceConfig", definition["devices"])
    c.check("Parameter", client.get("/api/parameters").json())

    # błędy
    err = client.post("/api/analyze", json={"scenario": {"rooms": {"a": "A"}, "devices": [
        {"id": "x", "archetype": "nie_ma_takiego", "room": "a"}]}})
    assert err.status_code == 422
    c.check("ApiErrorBody", err.json())

    unchecked = set(INTERFACES) - c.checked - SLOW_INTERFACES
    assert not unchecked, f"interfejsy types.ts bez sprawdzenia w tym teście: {sorted(unchecked)}"


def test_enumerations_known_to_frontend(client, analysis):
    statuses = parse_union(TYPES_SRC, "FlowStatus")
    api_statuses = {f["status"] for x in analysis["explanations"].values() if not x["core"] for f in x["flows"]}
    assert api_statuses <= statuses, f"frontend nie zna statusów przepływu {api_statuses - statuses}"
    domain = SOURCES["components/domain.tsx"]
    for s in statuses:
        assert f"'{s}'" in domain, f"components/domain.tsx nie ma opisu statusu {s}"
    prov = parse_union(TYPES_SRC, "Provenance")
    api_prov = {at["provenance"] for a in client.get("/api/archetypes").json().values() for at in a["attributes"].values()}
    api_prov |= {c["provenance"] for x in analysis["explanations"].values() if not x["core"] for c in x["criteria"]}
    assert api_prov <= prov and prov == {"declared", "tested", "assumed", "unknown"}
    assert parse_union(TYPES_SRC, "Remote") == {"relay", "vpn", "none"}


def test_scenario_definition_roundtrip(client, analysis):
    """Frontend edytuje definicję z GET /api/scenarios/{id} i odsyła ją jako pełny scenariusz – wynik bez zmian."""
    raw = client.get(f"/api/scenarios/{REFERENCE}").json()
    raw.pop("warnings")
    r = client.post("/api/analyze", json={"scenario": raw, "explain": True})
    assert r.status_code == 200, r.text
    assert r.json()["assignment"] == analysis["assignment"]
    assert r.json()["kpis"] == analysis["kpis"]


def test_frontend_edit_matches_variant_scenario(client):
    """Edycja z panelu urządzenia (VPN + lokalnie dla kamery w ogrodzie) = wariant przez extends + modify_devices."""
    raw = client.get(f"/api/scenarios/{REFERENCE}").json()
    raw.pop("warnings")
    for d in raw["devices"]:
        if d["id"] == "kamera_ogrod":
            d.update(remote="vpn", local=True)
    edited = client.post("/api/analyze", json={"scenario": raw}).json()
    ref = client.post("/api/analyze", json={"scenario": {
        "extends": REFERENCE, "modify_devices": {"kamera_ogrod": {"remote": "vpn", "local": True}}}}).json()
    assert edited["assignment"] == ref["assignment"]
    assert edited["kpis"]["J"] == pytest.approx(ref["kpis"]["J"])


@pytest.mark.slow
def test_experiments_contract(client):
    c = Contract()
    sw = client.post("/api/sweep", json={"scenario": {"extends": REFERENCE}, "param": "s1_gate", "values": [5, 6, 8]}).json()
    c.check("SweepResult", sw)
    c.check("SweepParam", sw["param"])
    c.check("SweepPoint", sw["points"])
    c.check("SweepThreshold", sw["thresholds"])
    sm = client.post("/api/sweep/summary", json={"scenario": {"extends": REFERENCE}, "params": ["lambda"]}).json()
    c.check("SummaryResult", sm)
    c.check("SummaryRow", sm["rows"])
    assert c.checked == SLOW_INTERFACES


def test_types_parser():
    src = """
    /** opis, http://example */
    // komentarz z scenarios/*.yaml
    export interface A { x: number; y?: string; // komentarz
      z: Record<string, B>; }
    export interface B extends A { w: boolean }
    export type U = 'a' | 'b';
    """
    ifs = parse_interfaces(src)
    assert ifs["A"] == {"x": True, "y": False, "z": True}
    assert ifs["B"] == {"x": True, "y": False, "z": True, "w": True}
    assert parse_union(src, "U") == {"a", "b"}
