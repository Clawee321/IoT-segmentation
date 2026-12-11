from __future__ import annotations

import pytest
import yaml

from engine import SchemaError, load_rubric, load_scenario
from engine.schema import ASSUMPTION, DATA_DIR, Provenance, build_scenario

from .conftest import SCENARIOS
from .helpers import ARCHETYPES, RUBRIC, ROOMS, scenario


def _write_rubric(tmp_path, mutate):
    raw = yaml.safe_load((DATA_DIR / "rubric.yaml").read_text(encoding="utf-8"))
    mutate(raw)
    path = tmp_path / "rubric.yaml"
    path.write_text(yaml.safe_dump(raw, allow_unicode=True), encoding="utf-8")
    return path


def test_reference_loads(ref):
    assert len(ref.devices) == 20
    assert len(ref.rooms) == 7
    assert ref.settings.iot_networks == 3
    assert ref.available_zones == ("S1", "S2", "S3")


def test_every_rubric_value_has_source():
    rub = load_rubric()
    assert rub.warnings == ()
    for c in rub.criteria.values():
        assert c.source and c.weight.source
        assert all(lv.source for lv in c.levels.values())
    assert all(cap.source for cap in rub.capabilities.values())
    assert rub.s1_gate.is_assumption and rub.target_threshold.is_assumption and rub.near_gate_margin.is_assumption


# Provisions oznaczone w ETSI EN 303 645 V3.1.3 jako „Void” (zastąpione wariantami A/B) – nie wolno ich cytować.
VOID_PROVISIONS_V313 = {"5.3-4", "5.3-6", "5.3-15", "5.6-4", "5.13-1"}


def test_criteria_sources_cite_verified_v313():
    import re

    for c in load_rubric().criteria.values():
        assert c.source.startswith("ETSI EN 303 645 V3.1.3 (2024-09)"), c.key
        assert "TODO" not in c.source and "V2.1.1" not in c.source
        cited = set(re.findall(r"\b5\.\d+-\d+[AB]?\b", c.source + " ".join(c.refs)))
        assert cited, c.key
        assert not cited & VOID_PROVISIONS_V313, (c.key, cited & VOID_PROVISIONS_V313)


def test_criteria_have_test_procedures_and_level_notes():
    for c in load_rubric().criteria.values():
        assert any(r.startswith("TS 103 701") for r in c.refs), c.key
        assert all(lv.note for lv in c.levels.values()), c.key


def test_zone_policy_refs():
    rub = load_rubric()
    joined = " ".join(rub.zone_policy_refs)
    assert "RFC 8520 §" in joined and "NIST SP 1800-15B" in joined
    assert "TODO" not in rub.zone_policy_source


def test_invalid_refs_is_error(tmp_path):
    def broken(raw):
        raw["criteria"]["cred"]["refs"] = "jeden tekst zamiast listy"
        raw["zone_policy_refs"] = [""]

    with pytest.raises(SchemaError) as exc:
        load_rubric(_write_rubric(tmp_path, broken))
    assert len(exc.value.errors) == 2


def test_assessed_archetype_attributes_have_notes():
    for a in ARCHETYPES.values():
        if a.core:
            continue
        for ck, at in a.attributes.items():
            assert at.note, (a.key, ck)
            if at.provenance is Provenance.DECLARED:
                assert "TS 103 701" in at.note or "Wynika z" in at.note, (a.key, ck)


def test_missing_source_marked_as_assumption(tmp_path):
    def drop(raw):
        del raw["criteria"]["cred"]["weight"]["source"]
        del raw["capabilities"]["video"]["source"]

    rub = load_rubric(_write_rubric(tmp_path, drop))
    assert rub.criteria["cred"].weight.source == ASSUMPTION
    assert rub.criteria["cred"].weight.is_assumption
    assert rub.capabilities["video"].source == ASSUMPTION
    assert any("cred.weight" in w and ASSUMPTION in w for w in rub.warnings)
    assert any("video" in w for w in rub.warnings)


def test_invalid_rubric_reports_all_errors(tmp_path):
    def broken(raw):
        raw["criteria"]["cred"]["scale"]["unique"]["points"] = 12
        raw["networks"][1] = ["S1"]          # brak strefy zapasowej S3

    with pytest.raises(SchemaError) as exc:
        load_rubric(_write_rubric(tmp_path, broken))
    assert len(exc.value.errors) == 2


def test_provenance_mapping():
    a = ARCHETYPES["cheap_cam"]
    assert a.attributes["enc"].provenance is Provenance.UNKNOWN
    assert a.attributes["cred"].provenance is Provenance.ASSUMED


def test_unknown_capability_is_error(tmp_path):
    # P3: prototyp przyjmował K = 0 dla nieznanej funkcji.
    raw = yaml.safe_load((DATA_DIR / "archetypes.yaml").read_text(encoding="utf-8"))
    raw["archetypes"]["cheap_bulb"]["capabilities"] = ["light", "laser"]
    path = tmp_path / "archetypes.yaml"
    path.write_text(yaml.safe_dump(raw, allow_unicode=True), encoding="utf-8")
    from engine.schema import load_archetypes

    with pytest.raises(SchemaError, match="laser"):
        load_archetypes(path, RUBRIC)


def test_ip_device_without_cloud_mode_is_error(tmp_path):
    raw = yaml.safe_load((DATA_DIR / "archetypes.yaml").read_text(encoding="utf-8"))
    del raw["archetypes"]["tv"]["cloud"]
    path = tmp_path / "archetypes.yaml"
    path.write_text(yaml.safe_dump(raw, allow_unicode=True), encoding="utf-8")
    from engine.schema import load_archetypes

    with pytest.raises(SchemaError, match="cloud"):
        load_archetypes(path, RUBRIC)


@pytest.mark.parametrize(
    "device, fragment",
    [
        ({"id": "x", "archetype": "nope", "room": "sal"}, "nieznany archetyp"),
        ({"id": "x", "archetype": "tv", "room": "strych"}, "nieznane pomieszczenie"),
        ({"id": "x", "archetype": "lock", "room": "sal", "remote": "lte"}, "remote"),
        ({"id": "x", "archetype": "tv", "room": "sal", "local": True}, "trybu lokalnego"),
        ({"id": "x", "archetype": "lock", "room": "sal", "nas": True}, "NAS"),
        ({"id": "x", "archetype": "tv", "room": "sal", "overrides": {"upd": "magic"}}, "spoza skali"),
    ],
)
def test_invalid_device(device, fragment):
    with pytest.raises(SchemaError, match=fragment):
        scenario([device])


def test_duplicate_id_is_error():
    with pytest.raises(SchemaError, match="powtórzone"):
        scenario([{"id": "a", "archetype": "tv", "room": "sal"}, {"id": "a", "archetype": "tv", "room": "sal"}])


def test_zigbee_without_hub_warns():
    scn = scenario([{"id": "lampa", "archetype": "zb_bulb", "room": "sal"}])
    assert any("bez huba" in w for w in scn.warnings)


def _copy_reference(tmp_path):
    (tmp_path / "base.yaml").write_text((SCENARIOS / "dom_rodzinny.yaml").read_text(encoding="utf-8").replace(
        "../data/", str(DATA_DIR).replace("\\", "/") + "/"), encoding="utf-8")


def test_variant_extends_base(tmp_path):
    _copy_reference(tmp_path)
    (tmp_path / "v.yaml").write_text(
        "extends: base.yaml\nname: wariant\nsettings: {iot_networks: 1}\n"
        "modify_devices:\n  kamera_ogrod: {remote: vpn, local: true}\n  niania: {archetype: local_cam}\n"
        "remove_devices: [pralka]\n"
        "add_devices:\n  - {id: kamera_garaz, archetype: cheap_cam, room: ogr}\n", encoding="utf-8")
    scn = load_scenario(tmp_path / "v.yaml")
    cam = scn.device("kamera_ogrod")
    assert (cam.remote, cam.local, cam.nas) == ("vpn", True, True)
    nanny = scn.device("niania")
    assert nanny.archetype == "local_cam" and nanny.overrides == {}
    ids = [d.id for d in scn.devices]
    assert "pralka" not in ids and ids[-1] == "kamera_garaz" and len(ids) == 20
    assert scn.name == "wariant" and scn.settings.iot_networks == 1


def test_variant_with_missing_device_is_error(tmp_path):
    _copy_reference(tmp_path)
    (tmp_path / "v.yaml").write_text("extends: base.yaml\nmodify_devices:\n  brak: {remote: vpn}\n", encoding="utf-8")
    with pytest.raises(SchemaError, match="brak"):
        load_scenario(tmp_path / "v.yaml")


def test_with_settings_validates(ref):
    assert ref.with_settings(iot_networks=2).available_zones == ("S1", "S3")
    with pytest.raises(SchemaError):
        ref.with_settings(iot_networks=5)


def test_unknown_setting_is_error():
    raw = {"rooms": ROOMS, "settings": {"lambda": 1.0}, "devices": []}
    with pytest.raises(SchemaError, match="lambda"):
        build_scenario(raw, RUBRIC, ARCHETYPES)


def test_build_scenario_from_dict():
    raw = {"rooms": ROOMS, "devices": [{"id": "t", "archetype": "tv", "room": "sal", "overrides": {"upd": "auto"}}]}
    scn = build_scenario(raw, RUBRIC, ARCHETYPES)
    assert scn.device("t").overrides == {"upd": "auto"}
