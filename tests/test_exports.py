from __future__ import annotations

import json

from engine import analyze, to_csv, to_json, to_markdown, to_nftables
from engine.__main__ import main
from engine.fmt import f0, f1, f2, plural

from .conftest import SCENARIOS


def test_number_formatting_matches_javascript():
    assert f2(1.125) == "1,13"            # toFixed: dokładna wartość binarna, remis w górę
    assert f2(0.475) == "0,47"            # 0,475 w binarnym jest nieco mniej niż 0,475
    assert f1(0.25) == "0,3"              # Math.round(2,5) = 3
    assert f1(-0.04) == "0,0"
    assert f0(56.5) == "57"
    assert [plural(n, "wyjątek", "wyjątki", "wyjątków") for n in (1, 2, 5, 12, 22)] == [
        "wyjątek", "wyjątki", "wyjątków", "wyjątków", "wyjątki"]


def test_markdown_extended(ref):
    md = to_markdown(analyze(ref, with_verification=True))
    assert md.startswith("# Segmentacja domu IoT – raport")
    assert "## Metoda przydziału" in md
    assert "przydział optymalny" in md
    assert "## Wartości oznaczone jako ZAŁOŻENIE" in md


def test_csv_shape(ref):
    an = analyze(ref)
    lines = to_csv(an).splitlines()
    assert lines[0].startswith("urzadzenie;pomieszczenie;archetyp")
    assert len(lines) == 1 + an.kpis.iot_devices
    assert all(len(line.split(";")) == 12 for line in lines)


def test_nftables_contains_exceptions(ref):
    nft = to_nftables(analyze(ref))
    assert nft.startswith("# Strefy: C=vlan10, S1=vlan20, S2=vlan30, S3=vlan40")
    assert "policy drop;" in nft
    assert 'iifname "vlan10" oifname "vlan40" drop' in nft
    assert "tcp dport 445" in nft


def test_json_roundtrip(ref):
    an = analyze(ref, with_verification=True)
    data = json.loads(to_json(an))
    assert data["assignment"] == an.assignment
    assert data["kpis"]["exceptions"] == an.kpis.exceptions
    assert data["verification"]["differing"] == []
    tv = next(d for d in data["devices"] if d["id"] == "tv")
    assert tv["zone"] == "S2" and sorted(tv["reachable"]) == ["kamera_ogrod", "kamera_wejscie", "nas"]


def test_explain(ref):
    an = analyze(ref)
    ex = an.explain("niania")
    assert ex["zone"] == "S3"
    assert len(ex["criteria"]) == 6
    assert any(c["provenance"] == "unknown" and c["points"] == 0 for c in ex["criteria"])
    assert sum(a["chosen"] for a in ex["alternatives"]) == 1
    assert ex["s1_blocked_by"] == ["niania"]
    lamp = an.explain("lampa_salon")
    assert lamp["zone_inherited_from_hub"] and lamp["zone"] == an.assignment["hub"]
    assert an.explain("nas")["core"] is True


def test_explain_sources():
    from .helpers import scenario

    scn = scenario([
        {"id": "nas", "archetype": "nas", "room": "gab"},
        {"id": "kam", "archetype": "cheap_cam", "room": "sal", "overrides": {"enc": "tls"}},
    ])
    crit = {c["criterion"]: c for c in analyze(scn).explain("kam")["criteria"]}
    enc, cred = crit["Szyfrowanie"], crit["Hasła domyślne"]
    assert enc["source"].startswith("ETSI EN 303 645 V3.1.3")
    assert any(r.startswith("TS 103 701") for r in enc["refs"])
    assert "5.5-1" in enc["level_note"]
    assert enc["provenance"] == "tested" and enc["attribute_note"] is None  # nadpisanie egzemplarza
    assert "5.1-1" in cred["level_note"] and "Hipoteza" in cred["attribute_note"]


def test_deterministic_outputs(ref):
    assert to_json(analyze(ref)) == to_json(analyze(ref))


def test_cli(capsys):
    assert main([str(SCENARIOS / "dom_rodzinny.yaml"), "--format", "csv"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("urzadzenie;")


def test_cli_reports_schema_errors(tmp_path, capsys):
    bad = tmp_path / "zly.yaml"
    bad.write_text("rooms: {a: A}\ndevices:\n  - {id: x, archetype: brak, room: a}\n", encoding="utf-8")
    assert main([str(bad)]) == 2
    assert "nieznany archetyp" in capsys.readouterr().err
