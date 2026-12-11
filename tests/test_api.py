"""Testy API (FastAPI): wynik API musi być identyczny z wynikiem silnika dla tego samego wejścia."""

from __future__ import annotations

import json
from dataclasses import replace

import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from app.api import create_app  # noqa: E402
from app.models import MAX_SWEEP_VALUES  # noqa: E402
from engine import (  # noqa: E402
    ModelOptions, analyze, load_scenario, to_csv, to_dict, to_json, to_markdown, to_nftables,
)
from engine import experiments as ex  # noqa: E402
from engine.schema import Provenance  # noqa: E402

from .conftest import REFERENCE, SCENARIOS  # noqa: E402

ALL_SCENARIOS = sorted(p.stem for p in SCENARIOS.glob("*.yaml"))


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(create_app())


def norm(obj):
    """Postać po serializacji JSON (krotki → listy), jak w odpowiedzi API."""
    return json.loads(json.dumps(obj, ensure_ascii=False))


def engine_result(name: str, **kw):
    return analyze(load_scenario(SCENARIOS / f"{name}.yaml"), **kw)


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
    assert r.status_code in (302, 307) and r.headers["location"] == "/ui/"
    assert client.get("/openapi.json").status_code == 200


def test_rubric_has_sources_for_every_value(client, ref):
    rub = client.get("/api/rubric").json()
    assert set(rub["criteria"]) == set(ref.rubric.criteria)
    for c in rub["criteria"].values():
        assert c["source"] and c["weight"]["source"]
        assert c["worst"] in c["levels"]
        assert all(lv["source"] for lv in c["levels"].values())
    assert all(cap["source"] for cap in rub["capabilities"].values())
    assert rub["s1_gate"]["value"] == ref.rubric.s1_gate.value
    assert rub["model"]["risk_base"]["assumption"] is ref.rubric.model.risk_base.is_assumption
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
        "name": "Kawalerka", "settings": {"lambda": 0.5, "iot_networks": 2}, "rooms": {"pok": "Pokój"},
        "devices": [{"id": "telefon", "archetype": "pc", "room": "pok"},
                    {"id": "kamera", "archetype": "cheap_cam", "room": "pok", "overrides": {}}],
    }}
    out = post(client, body).json()
    assert out["scenario"] == "Kawalerka"
    assert out["settings"] == {"lambda": 0.5, "iot_networks": 2}
    assert [d["id"] for d in out["devices"]] == ["telefon", "kamera"]
    assert "kamera" in out["assignment"]


def test_overrides_match_cli_semantics(client, ref):
    body = {"scenario": {"extends": REFERENCE}, "lam": 0.5, "networks": 2, "prototype_compat": True}
    scn = ref.with_settings(lam=0.5, iot_networks=2).with_options(ModelOptions.prototype())
    assert post(client, body).json() == norm(to_dict(analyze(scn)))
    r = client.get(f"/api/scenarios/{REFERENCE}/analysis?lam=0.5&networks=2&prototype_compat=true")
    assert r.json() == norm(to_dict(analyze(scn)))


@pytest.mark.slow
def test_verify_and_sensitivity(client):
    out = post(client, {"scenario": {"extends": REFERENCE}, "verify": True, "sensitivity": True}).json()
    assert out == norm(to_dict(engine_result(REFERENCE, with_verification=True, with_sensitivity=True)))
    assert out["verification"]["skipped"] is False
    assert any("sensitivity" in d for d in out["devices"])


@pytest.mark.parametrize("fmt, render, media", [
    ("md", to_markdown, "text/markdown"),
    ("csv", to_csv, "text/csv"),
    ("nft", to_nftables, "text/plain"),
])
def test_text_exports_match_engine(client, fmt, render, media):
    an = engine_result(REFERENCE, with_verification=True)
    r = post(client, {"scenario": {"extends": REFERENCE}, "verify": True}, fmt)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith(media)
    assert r.text == render(an)
    r = client.get(f"/api/scenarios/{REFERENCE}/analysis?format={fmt}&verify=true")
    assert r.text == render(an)


def test_json_export_is_to_dict(client):
    r = post(client, {"scenario": {"extends": REFERENCE}}, "json")
    assert r.headers["content-type"].startswith("application/json")
    assert r.json() == json.loads(to_json(engine_result(REFERENCE)))


def test_deterministic(client):
    body = {"scenario": {"extends": "dom_wielopokoleniowy"}, "lam": 2}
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
    assert r.json()["sensitivity"] is None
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
    ({"scenario": {"extends": REFERENCE}, "lam": -1}, "λ"),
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
])
def test_structure_errors(client, body, contains):
    out = assert_errors(post(client, body), contains=contains)
    assert out["detail"] == "Niepoprawna struktura żądania"


def test_unknown_format(client):
    assert_errors(post(client, {"scenario": {"extends": REFERENCE}}, "pdf"), contains="format")


# ---------------------------------------------------------------------------
# Wrażliwość
# ---------------------------------------------------------------------------


def test_parameters(client, ref):
    params = {p["name"]: p for p in client.get("/api/parameters").json()}
    assert list(params) == list(ex.parameters(ref))
    assert params["lambda"]["value"] == ref.settings.lam
    assert_errors(client.get("/api/parameters?scenario=nie_ma"), 404)


def test_sweep_matches_engine(client, ref):
    body = {"scenario": {"extends": REFERENCE}, "param": "risk_k_slope", "values": [0.02, 0.06, 0.1]}
    want = ex.sweep(ref, "risk_k_slope", [0.02, 0.06, 0.1])
    assert post(client, body, path="/api/sweep").json() == norm(ex.sweep_to_dict(want))
    assert post(client, body, "csv", path="/api/sweep").text == ex.sweep_to_csv(want)
    assert post(client, body, "md", path="/api/sweep").text == ex.sweep_to_markdown(want)


def test_sweep_errors(client):
    base = {"scenario": {"extends": REFERENCE}}
    assert_errors(post(client, {**base, "param": "nie_ma"}, path="/api/sweep"), contains="Nieznany parametr")
    assert_errors(post(client, {**base, "param": "lambda", "values": [-1]}, path="/api/sweep"), contains="poza zakresem")
    assert_errors(post(client, {**base, "param": "lambda", "values": []}, path="/api/sweep"), contains="values")
    too_many = [i / 100 for i in range(MAX_SWEEP_VALUES + 1)]
    assert_errors(post(client, {**base, "param": "lambda", "values": too_many}, path="/api/sweep"), contains="values")
    assert_errors(post(client, {**base, "param": "lambda"}, "nft", path="/api/sweep"), contains="format")


@pytest.mark.slow
def test_summary_matches_engine(client, ref):
    body = {"scenario": {"extends": REFERENCE}, "params": ["lambda", "s1_gate"]}
    want = ex.summary(ref, ["lambda", "s1_gate"])
    assert post(client, body, path="/api/sweep/summary").json() == norm(ex.summary_to_dict(want))
    assert post(client, body, "md", path="/api/sweep/summary").text == ex.summary_to_markdown(want)
    assert_errors(post(client, {**body, "params": ["nie_ma"]}, path="/api/sweep/summary"), contains="Nieznany parametr")
    assert_errors(post(client, {**body, "params": []}, path="/api/sweep/summary"), contains="params")
