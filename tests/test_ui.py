"""Testy interfejsu Streamlit (ui/): schemat sieci, tabele, edycja konfiguracji i uruchomienie aplikacji.

Interfejs nie ma własnej logiki modelu – testy pilnują, żeby to, co pokazuje, było wiernym obrazem wyniku silnika:
- schemat (DOT) zawiera każde urządzenie, każdą strefę, każdy przepływ (status = decyzja silnika) i każdą ścieżkę ataku,
- tabele mają po jednym wierszu na urządzenie / wyjątek / przepływ odrzucony / dane wychodzące,
- edycja tabel konfiguracji daje scenariusz, który silnik analizuje tak samo jak równoważny plik YAML,
- aplikacja uruchamia się dla każdego scenariusza bez wyjątków, a wskaźniki równają się `Analysis.summary()`.
"""

from __future__ import annotations

import re

import pandas as pd
import pytest

from app import service as svc
from engine import analyze, load_scenario
from engine.flows import RADIO, REJECTED
from ui.diagram import FLOW_TYPES, DiagramOptions, network_dot
from ui.tables import (
    attack_paths_table, data_out_table, devices_table, editor_to_raw, flow_entries_table, headline, overrides_text,
)

from .conftest import REFERENCE, ROOT, SCENARIOS

NAMES = sorted(p.stem for p in SCENARIOS.glob("*.yaml"))
ALL_TYPES = frozenset(FLOW_TYPES)
STATUS_ORDER = (REJECTED, "warunkowy", "wyjątek", "dozwolony", RADIO)


@pytest.fixture(scope="module", params=NAMES)
def an(request):
    return analyze(load_scenario(SCENARIOS / f"{request.param}.yaml"))


@pytest.fixture(scope="module")
def ref_an():
    return analyze(load_scenario(SCENARIOS / f"{REFERENCE}.yaml"))


def expected_flows(an, focus=None) -> dict[str, int]:
    """Przepływy narysowane na schemacie: jeden na urządzenie i typ (bez radia), status = najgorszy z decyzji."""
    out: dict[str, int] = {}
    for r in an.devices.values():
        if r.core or (focus and r.id != focus):
            continue
        by_type: dict[str, list[str]] = {}
        for x in r.decisions:
            if x.flow.type != "radio":
                by_type.setdefault(x.flow.type, []).append(x.status)
        for statuses in by_type.values():
            st = min(statuses, key=STATUS_ORDER.index)
            out[st] = out.get(st, 0) + 1
    return out


# ---------------------------------------------------------------------------
# Schemat sieci
# ---------------------------------------------------------------------------


def test_diagram_has_every_device_and_zone(an):
    dot = network_dot(an).dot
    assert dot.count("{") == dot.count("}")
    for i in an.devices:
        assert f'"d_{i}" [label=' in dot, i
    for z in ("C", *an.zones):
        assert f'subgraph "cluster_{z}"' in dot, z
    if an.members("X"):
        assert 'subgraph "cluster_X"' in dot


def test_diagram_flows_match_engine(an):
    d = network_dot(an, DiagramOptions(flow_types=ALL_TYPES))
    assert d.flows == expected_flows(an)


def test_diagram_attack_paths_match_engine(an):
    d = network_dot(an)
    assert d.attacks == len(an.paths.pairs) + len(an.paths.core_reach)
    flat = network_dot(an, DiagramOptions(flat=True))
    assert flat.attacks == len(an.flat_paths.pairs) + len(an.flat_paths.core_reach)
    assert flat.flows == {}                     # płaska sieć: bez decyzji przepływów segmentacji
    assert network_dot(an, DiagramOptions(attacks=False)).attacks == 0


def test_diagram_focus_on_device(ref_an):
    for i, r in ref_an.devices.items():
        d = network_dot(ref_an, DiagramOptions(flow_types=ALL_TYPES, focus=i))
        assert d.flows == expected_flows(ref_an, focus=i), i
        assert d.attacks == (sum(1 for a, t in ref_an.paths.pairs if i in (a, t))
                             + (i in ref_an.paths.core_reach))


def test_diagram_reference_core_protection(ref_an):
    """Scenariusz referencyjny: odtwarzanie TV z NAS odrzucone (F2), zapis kamery przy wejściu – wyjątek (F4)."""
    tv = network_dot(ref_an, DiagramOptions(flow_types=frozenset({"nas"}), focus="tv")).dot
    assert re.search(r'"d_tv" -> "d_nas" \[[^\]]*arrowhead="tee"', tv)
    assert "F2 odrzucony" in tv
    cam = network_dot(ref_an, DiagramOptions(flow_types=frozenset({"nas"}), focus="kamera_wejscie")).dot
    assert re.search(r'"d_kamera_wejscie" -> "d_nas" \[[^\]]*xlabel="F4 wyjątek"', cam)


def test_diagram_zone_uplinks_aggregate_internet_flows(ref_an):
    dot = network_dot(ref_an, DiagramOptions(flow_types=frozenset({"cloud"}))).dot
    for z in ref_an.zones:
        n = sum(1 for r in ref_an.members(z) if any(x.flow.type == "cloud" for x in r.decisions))
        if n:
            assert re.search(rf'internet -> "d_[^"]+" \[[^\]]*lhead="cluster_{z}"[^\]]*label="chmura ×{n}', dot), z


def test_diagram_deterministic(ref_an):
    assert network_dot(ref_an).dot == network_dot(ref_an).dot


# ---------------------------------------------------------------------------
# Tabele
# ---------------------------------------------------------------------------


def test_tables_mirror_engine(an):
    df = devices_table(an)
    assert list(df["id"]) == list(an.devices)
    for _, row in df.iterrows():
        r = an.devices[row["id"]]
        assert row["Reguła"] == r.assignment.rule
        assert f" {r.zone}" in row["Strefa"]
    assert len(flow_entries_table(an, an.exceptions)) == len(an.exceptions)
    assert len(flow_entries_table(an, an.rejected)) == len(an.rejected)
    assert len(data_out_table(an)) == len(an.data_out)
    assert len(attack_paths_table(an)) == len(an.paths.pairs) + len(an.paths.core_reach)
    s = an.summary()
    assert f"{s['core_reach_flat']} → {s['core_reach']}" in headline(an)


# ---------------------------------------------------------------------------
# Edycja konfiguracji
# ---------------------------------------------------------------------------


def editor_frames(raw):
    rooms = pd.DataFrame([{"id": k, "nazwa": v} for k, v in raw["rooms"].items()])
    devices = pd.DataFrame([{
        "id": d["id"], "archetype": d["archetype"], "room": d["room"], "remote": d.get("remote", "relay"),
        "local": bool(d.get("local")), "nas": bool(d.get("nas")), "overrides": overrides_text(d.get("overrides")),
    } for d in raw["devices"]])
    return rooms, devices


@pytest.mark.parametrize("name", NAMES)
def test_editor_round_trip(name):
    store = svc.ScenarioStore()
    raw = svc.scenario_to_raw(store.load(name))
    rooms, devices = editor_frames(raw)
    new, errors = editor_to_raw(raw["name"], raw, rooms, devices)
    assert not errors and new == raw


def test_editor_garden_camera_vpn_local_goes_to_s2():
    """Edycja kamery w ogrodzie (VPN + sterowanie lokalne) = wariant scenariusza referencyjnego → strefa S2."""
    store = svc.ScenarioStore()
    raw = svc.scenario_to_raw(store.load(REFERENCE))
    rooms, devices = editor_frames(raw)
    idx = devices.index[devices["id"] == "kamera_ogrod"][0]
    devices.loc[idx, "remote"] = "vpn"
    devices.loc[idx, "local"] = True
    new, errors = editor_to_raw(raw["name"], raw, rooms, devices)
    assert not errors
    an = svc.run_analysis(store.build(new))
    assert an.devices["kamera_ogrod"].zone == "S2"
    variant = store.build({"extends": REFERENCE, "modify_devices": {
        "kamera_ogrod": {"remote": "vpn", "local": True}}})
    assert svc.analysis_payload(an) == svc.analysis_payload(svc.run_analysis(variant))


def test_editor_skips_empty_rows_and_reports_bad_overrides():
    raw = {"name": "x", "settings": {"iot_networks": 3}, "rooms": {}, "devices": []}
    rooms = pd.DataFrame([{"id": "sal", "nazwa": "Salon"}, {"id": None, "nazwa": None}])
    devices = pd.DataFrame([
        {"id": "kam", "archetype": "local_cam", "room": "sal", "remote": None, "local": None, "nas": None,
         "overrides": "upd=auto, zle"},
        {"id": None, "archetype": None, "room": None, "remote": None, "local": None, "nas": None, "overrides": None},
    ])
    new, errors = editor_to_raw("", raw, rooms, devices)
    assert new["rooms"] == {"sal": "Salon"}
    assert new["devices"] == [{"id": "kam", "archetype": "local_cam", "room": "sal", "remote": "relay",
                               "overrides": {"upd": "auto"}}]
    assert len(errors) == 1 and "zle" in errors[0]


# ---------------------------------------------------------------------------
# Aplikacja (Streamlit AppTest – bez przeglądarki)
# ---------------------------------------------------------------------------

APP = str(ROOT / "ui" / "streamlit_app.py")


def metrics(at) -> dict[str, str]:
    return {m.label: m.value for m in at.metric}


def run_app():
    from streamlit.testing.v1 import AppTest

    at = AppTest.from_file(APP, default_timeout=60)
    at.run()
    assert not at.exception, [e.message for e in at.exception]
    return at


@pytest.mark.parametrize("name", NAMES)
def test_app_renders_each_scenario(name):
    pytest.importorskip("streamlit")
    at = run_app()
    if name != at.session_state["scenario_id"]:
        at.selectbox(key="scenario_select").set_value(name).run()
    assert not at.exception, [e.message for e in at.exception]
    an = analyze(load_scenario(SCENARIOS / f"{name}.yaml"))
    s = an.summary()
    m = metrics(at)
    assert m["Ścieżki ataku → cenne cele"] == str(s["pairs"])
    assert m["Słabe urządzenia z drogą do Rdzenia"] == str(s["core_reach"])
    assert m["Odrzucone przepływy"] == str(s["rejected"])
    assert at.title[0].value == an.scenario.name
    assert len(at.get("graphviz_chart")) == 1


def test_app_networks_setting_matches_engine():
    pytest.importorskip("streamlit")
    at = run_app()
    for n in (1, 2, 3):
        at.radio(key="networks").set_value(n).run()
        assert not at.exception
        an = analyze(load_scenario(SCENARIOS / f"{REFERENCE}.yaml").with_settings(iot_networks=n))
        assert metrics(at)["Ścieżki ataku → cenne cele"] == str(an.summary()["pairs"])
        assert at.session_state["raw"]["settings"]["iot_networks"] == n
