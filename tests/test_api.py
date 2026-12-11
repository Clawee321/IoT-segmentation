"""Testy API (FastAPI): wynik API musi być identyczny z wynikiem silnika dla tego samego wejścia."""

from __future__ import annotations

import json
from dataclasses import replace

import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from app.api import create_app  # noqa: E402
from app import service as svc  # noqa: E402
from app.diagram import DiagramOptions, network_dot  # noqa: E402
from engine import analyze, load_scenario, to_dict, to_json, to_markdown, to_nftables  # noqa: E402
from engine.schema import Provenance  # noqa: E402

from .conftest import REFERENCE, SCENARIOS  # noqa: E402

ALL_SCENARIOS = sorted(p.stem for p in SCENARIOS.glob("*.yaml"))


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(create_app(static_dir=None))      # bez frontendu: `/` → /docs


def norm(obj):
    """Postać po serializacji JSON (krotki → listy), jak w odpowiedzi API."""
    return json.loads(json.dumps(obj, ensure_ascii=False))


def engine_result(name: str):
    return analyze(load_scenario(SCENARIOS / f"{name}.yaml"))


def post(client, body, fmt=None, path="/api/analyze"):
    return client.post(path + (f"?format={fmt}" if fmt else ""), json=body)


def assert_errors(r, status=422, contains=""):
    assert r.status_code == status, r.text
    body = r.json()
    if status == 422:
        assert body["errors"], body
        if contains:
            assert any(contains in e for e in body["errors"]), body["errors"]
    return body


# ---------------------------------------------------------------------------
# Informacje
# ---------------------------------------------------------------------------


def test_health_and_root(client):
    assert client.get("/api/health").json()["status"] == "ok"
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/docs"
    assert client.get("/openapi.json").status_code == 200


def test_frontend_served_at_root(tmp_path):
    """Zbudowany frontend (index.html w katalogu statycznym) jest serwowany pod `/`; API i /docs działają dalej."""
    (tmp_path / "index.html").write_text("<!doctype html><title>UI</title>", encoding="utf-8")
    c = TestClient(create_app(static_dir=tmp_path))
    r = c.get("/")
    assert r.status_code == 200 and "<title>UI</title>" in r.text
    assert c.get("/api/health").json()["status"] == "ok"
    assert c.get("/docs").status_code == 200


def test_rubric_has_sources_for_every_value(client, ref):
    rub = client.get("/api/rubric").json()
    assert set(rub["criteria"]) == set(ref.rubric.criteria)
    for c in rub["criteria"].values():
        assert c["source"] and c["weight"]["source"]
        assert c["worst"] in c["levels"]
        assert all(lv["source"] for lv in c["levels"].values())
    assert all(cap["source"] for cap in rub["capabilities"].values())
    assert rub["s1_gate"]["value"] == ref.rubric.s1_gate.value
    assert rub["target_threshold"]["assumption"] is ref.rubric.target_threshold.is_assumption
    assert list(rub["rules"]) == [f"R{i}" for i in range(8)]
    assert list(rub["flow_rules"]) == [f"F{i}" for i in range(1, 8)]
    assert rub["criteria"]["cred"]["levels"]["universal"]["violates"] == "5.1-1"
    assert set(rub["zones"]) == set(ref.rubric.zones)
    assert rub["networks"] == {str(n): list(z) for n, z in ref.rubric.networks.items()}


def test_archetypes_with_provenance(client, ref):
    arch = client.get("/api/archetypes").json()
    assert set(arch) == set(ref.archetypes)
    provenances = {p.value for p in Provenance}
    for a in arch.values():
        assert all(at["provenance"] in provenances for at in a["attributes"].values())
    assert arch["hub"]["hub"] is True


# ---------------------------------------------------------------------------
# Scenariusze wbudowane
# ---------------------------------------------------------------------------


def test_scenario_list(client):
    items = {s["id"]: s for s in client.get("/api/scenarios").json()}
    assert sorted(items) == ALL_SCENARIOS
    ref = items[REFERENCE]
    assert ref["devices"] == 20 and ref["iot_devices"] == 17 and ref["rooms"] == 7


@pytest.mark.parametrize("name", ALL_SCENARIOS)
def test_builtin_analysis_matches_engine(client, name):
    r = client.get(f"/api/scenarios/{name}/analysis")
    assert r.status_code == 200, r.text
    assert r.json() == norm(to_dict(engine_result(name)))


@pytest.mark.parametrize("name", ALL_SCENARIOS)
def test_definition_round_trip(client, name):
    """Definicja z GET /api/scenarios/{name} odesłana do /api/analyze daje ten sam wynik co plik YAML."""
    definition = client.get(f"/api/scenarios/{name}").json()
    warnings = definition.pop("warnings")
    assert warnings == list(load_scenario(SCENARIOS / f"{name}.yaml").warnings)
    r = post(client, {"scenario": definition})
    assert r.status_code == 200, r.text
    assert r.json() == norm(to_dict(engine_result(name)))


def test_unknown_or_unsafe_scenario_name(client):
    assert_errors(client.get("/api/scenarios/nie_ma"), 404)
    assert_errors(client.get("/api/scenarios/..%2Fdata%2Frubric"), 404)
    assert_errors(client.get("/api/scenarios/nie_ma/analysis"), 404)


# ---------------------------------------------------------------------------
# Analiza dowolnej konfiguracji
# ---------------------------------------------------------------------------


def test_variant_via_extends_matches_engine(client, ref):
    body = {"scenario": {"extends": REFERENCE, "name": "wariant",
                         "modify_devices": {"kamera_ogrod": {"remote": "vpn", "local": True}}}}
    got = post(client, body).json()
    devices = tuple(replace(d, remote="vpn", local=True) if d.id == "kamera_ogrod" else d for d in ref.devices)
    want = norm(to_dict(analyze(replace(ref, devices=devices))))
    assert got.pop("scenario") == "wariant"
    want.pop("scenario")
    assert got == want


def test_add_and_remove_devices(client):
    body = {"scenario": {"extends": REFERENCE, "remove_devices": ["niania"],
                         "add_devices": [{"id": "kamera_garaz", "archetype": "cheap_cam", "room": "prz"}]}}
    ids = [d["id"] for d in post(client, body).json()["devices"]]
    assert "niania" not in ids and "kamera_garaz" in ids and len(ids) == 20


def test_inline_scenario(client):
    body = {"scenario": {
        "name": "Kawalerka", "settings": {"iot_networks": 2}, "rooms": {"pok": "Pokój"},
        "devices": [{"id": "telefon", "archetype": "pc", "room": "pok"},
                    {"id": "kamera", "archetype": "cheap_cam", "room": "pok", "overrides": {}}],
    }}
    out = post(client, body).json()
    assert out["scenario"] == "Kawalerka"
    assert out["settings"] == {"iot_networks": 2}
    assert [d["id"] for d in out["devices"]] == ["telefon", "kamera"]
    assert out["devices"][1]["zone"] == "S3"


def test_overrides_match_cli_semantics(client, ref):
    body = {"scenario": {"extends": REFERENCE}, "networks": 2}
    want = norm(to_dict(analyze(ref.with_settings(iot_networks=2))))
    assert post(client, body).json() == want
    assert client.get(f"/api/scenarios/{REFERENCE}/analysis?networks=2").json() == want


def test_variant_tv_without_nas_closes_core(client):
    body = {"scenario": {"extends": REFERENCE, "modify_devices": {"tv": {"nas": False}}}}
    out = post(client, body).json()
    assert out["summary"]["core_reach"] == 0 and out["summary"]["rejected"] == 0
    assert out["rejected"] == [] and not any("„tv”" in r for r in out["recommendations"])


@pytest.mark.parametrize("fmt, render, media", [
    ("md", to_markdown, "text/markdown"),
    ("nft", to_nftables, "text/plain"),
])
def test_text_exports_match_engine(client, fmt, render, media):
    an = engine_result(REFERENCE)
    r = post(client, {"scenario": {"extends": REFERENCE}}, fmt)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith(media)
    assert r.text == render(an)
    r = client.get(f"/api/scenarios/{REFERENCE}/analysis?format={fmt}")
    assert r.text == render(an)


def test_json_export_is_to_dict(client):
    r = post(client, {"scenario": {"extends": REFERENCE}}, "json")
    assert r.headers["content-type"].startswith("application/json")
    assert r.json() == json.loads(to_json(engine_result(REFERENCE)))


def test_deterministic(client):
    body = {"scenario": {"extends": "mieszkanie_zigbee"}, "networks": 3}
    assert post(client, body).content == post(client, body).content


# ---------------------------------------------------------------------------
# Uzasadnienia
# ---------------------------------------------------------------------------


def test_explanations(client):
    an = engine_result(REFERENCE)
    out = post(client, {"scenario": {"extends": REFERENCE}, "explain": True}).json()
    assert set(out["explanations"]) == {d.id for d in an.scenario.devices}
    assert out["explanations"]["zamek"] == norm(an.explain("zamek"))
    assert out["explanations"]["nas"]["core"] is True


def test_explain_endpoint(client):
    an = engine_result(REFERENCE)
    r = post(client, {"scenario": {"extends": REFERENCE}}, path="/api/explain/kamera_wejscie")
    assert r.status_code == 200
    assert r.json() == norm(an.explain("kamera_wejscie"))
    body = assert_errors(post(client, {"scenario": {"extends": REFERENCE}}, path="/api/explain/nie_ma"), 404)
    assert "nie_ma" in body["detail"]


def test_explain_only_in_json(client):
    assert_errors(post(client, {"scenario": {"extends": REFERENCE}, "explain": True}, "md"), contains="explain")


# ---------------------------------------------------------------------------
# Błędy wejścia
# ---------------------------------------------------------------------------


def test_engine_validation_errors_in_polish(client):
    body = {"scenario": {"rooms": {"a": "A"}, "devices": [
        {"id": "x", "archetype": "nie_ma", "room": "b"},
        {"id": "y", "archetype": "cheap_cam", "room": "a", "overrides": {"nie_ma": "1"}},
    ]}}
    body_out = assert_errors(post(client, body), contains="nieznany archetyp")
    assert body_out["detail"] == "Błędy w danych wejściowych"
    assert any("nieznane pomieszczenie" in e for e in body_out["errors"])
    assert any("nieznane kryterium" in e for e in body_out["errors"])


@pytest.mark.parametrize("body, contains", [
    ({"scenario": {"extends": REFERENCE}, "networks": 7}, "iot_networks"),
    ({"scenario": {"extends": "nie_ma"}}, "extends"),
    ({"scenario": {"extends": "../data/rubric"}}, "extends"),
    ({"scenario": {"extends": REFERENCE, "remove_devices": ["nie_ma"]}}, "remove_devices"),
    ({"scenario": {"extends": REFERENCE, "modify_devices": {"zamek": {"overrides": {"upd": "nie_ma"}}}}}, "spoza skali"),
    ({"scenario": {"rooms": {"a": "A"}, "devices": [{"id": "z", "archetype": "cheap_cam", "room": "a", "local": True}]}},
     "trybu lokalnego"),
])
def test_engine_rejects_invalid_values(client, body, contains):
    assert_errors(post(client, body), contains=contains)


@pytest.mark.parametrize("body, contains", [
    ({"scenario": {"rubric": "../../etc/passwd"}}, "scenario.rubric"),
    ({"scenario": {"archetypes": "x.yaml", "rooms": {}}}, "scenario.archetypes"),
    ({"scenario": {"extends": REFERENCE, "devices": []}}, "extends"),
    ({"scenario": {"rooms": {"a": "A"}, "add_devices": []}}, "wymagają extends"),
    ({"scenario": {"rooms": {"a": "A"}, "devices": [{"id": "x", "archetype": "pc", "room": "a", "remote": "x"}]}},
     "remote"),
    ({"scenario": {"rooms": {"a": "A"}, "devices": [{"id": "x", "room": "a"}]}}, "archetype"),
    ({}, "scenario"),
    ({"scenario": {"extends": REFERENCE}, "lam": 1}, "lam"),              # λ usunięte z modelu
])
def test_structure_errors(client, body, contains):
    out = assert_errors(post(client, body), contains=contains)
    assert out["detail"] == "Niepoprawna struktura żądania"


def test_unknown_format(client):
    assert_errors(post(client, {"scenario": {"extends": REFERENCE}}, "pdf"), contains="format")


# ---------------------------------------------------------------------------
# Interfejs graficzny: /api/view, /api/diagram, /api/normalize
# ---------------------------------------------------------------------------


def raw_of(name: str) -> dict:
    return svc.scenario_to_raw(svc.ScenarioStore().load(name))


@pytest.mark.parametrize("name", ALL_SCENARIOS)
def test_view_matches_engine(client, name):
    an = engine_result(name)
    r = post(client, {"scenario": raw_of(name)}, path="/api/view")
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["summary"] == an.summary()
    assert {d["id"]: d["zone"] for d in v["devices"]} == {i: x.zone for i, x in an.devices.items()}
    assert v["explanations"] == norm({i: an.explain(i) for i in an.devices})
    assert v["zone_order"] == svc.zone_order(an)
    assert sorted(m for z in v["zone_info"].values() for m in z["members"]) == sorted(an.devices)
    assert v["scenario_raw"] == raw_of(name)
    assert v["headline"] == svc.headline(an)
    for d in v["devices"]:
        assert d["label"] and d["room_label"] and d["archetype_label"]


def test_view_garden_camera_vpn_local_goes_to_s2(client):
    """Edycja w interfejsie (kamera w ogrodzie: VPN + sterowanie lokalne) = wariant scenariusza referencyjnego → S2."""
    raw = raw_of(REFERENCE)
    cam = next(d for d in raw["devices"] if d["id"] == "kamera_ogrod")
    cam.update(remote="vpn", local=True)
    v = post(client, {"scenario": raw}, path="/api/view").json()
    assert next(d for d in v["devices"] if d["id"] == "kamera_ogrod")["zone"] == "S2"
    variant = post(client, {"scenario": {"extends": REFERENCE, "modify_devices": {
        "kamera_ogrod": {"remote": "vpn", "local": True}}}}).json()
    extra = ("label", "room_label", "archetype_label")      # opisy dodane przez widok (nie wynik silnika)
    v["devices"] = [{k: x for k, x in d.items() if k not in extra} for d in v["devices"]]
    assert {k: v[k] for k in variant} == variant


def test_view_networks_setting(client):
    for n in (1, 2, 3):
        v = post(client, {"scenario": raw_of(REFERENCE), "networks": n}, path="/api/view").json()
        an = analyze(load_scenario(SCENARIOS / f"{REFERENCE}.yaml").with_settings(iot_networks=n))
        assert v["summary"] == an.summary() and v["scenario_raw"]["settings"]["iot_networks"] == n


def test_view_validation_errors(client):
    raw = raw_of(REFERENCE)
    raw["devices"][3]["overrides"] = {"upd": "xyz"}
    assert_errors(post(client, {"scenario": raw}, path="/api/view"), contains="xyz")


@pytest.mark.parametrize("opts", [
    {},
    {"flat": True},
    {"focus": "tv", "flow_types": ["cloud", "upd", "cli", "nas"]},
    {"attacks": False, "details": False, "flow_types": ["nas"]},
])
def test_diagram_endpoint_is_network_dot(client, opts):
    r = post(client, {"scenario": {"extends": REFERENCE}, "diagram": opts}, path="/api/diagram")
    assert r.status_code == 200, r.text
    full = {"flow_types": ["cloud", "cli", "nas"], "attacks": True, "flat": False, "focus": None, "details": True, **opts}
    d = network_dot(engine_result(REFERENCE), DiagramOptions(**{**full, "flow_types": frozenset(full["flow_types"])}))
    assert r.json() == {"dot": d.dot, "flows": d.flows, "attacks": d.attacks}


def test_diagram_errors(client):
    r = post(client, {"scenario": {"extends": REFERENCE}, "diagram": {"focus": "brak"}}, path="/api/diagram")
    assert r.status_code == 404
    assert_errors(post(client, {"scenario": {"extends": REFERENCE}, "diagram": {"flow_types": ["radio"]}},
                       path="/api/diagram"))


def test_normalize_expands_extends(client):
    r = post(client, {"scenario": {"extends": REFERENCE, "remove_devices": ["tv"]}}, path="/api/normalize")
    assert r.status_code == 200, r.text
    body = r.json()
    expected = raw_of(REFERENCE)
    expected["devices"] = [d for d in expected["devices"] if d["id"] != "tv"]
    assert {k: body[k] for k in expected} == expected
    assert isinstance(body["warnings"], list)
    assert_errors(post(client, {"scenario": {"rooms": {}, "devices": [{"id": "x", "archetype": "?", "room": "?"}]}},
                       path="/api/normalize"))
