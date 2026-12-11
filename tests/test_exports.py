from __future__ import annotations

import json

from engine import analyze, to_json, to_markdown, to_nftables
from engine.__main__ import main
from engine.fmt import f2, num, plural

from .conftest import SCENARIOS


def test_number_formatting():
    assert f2(5.35) == "5,35" and f2(9) == "9,00"
    assert num(6) == "6" and num(0.5) == "0,5"
    assert [plural(n, "wyjątek", "wyjątki", "wyjątków") for n in (1, 2, 5, 12, 22)] == [
        "wyjątek", "wyjątki", "wyjątków", "wyjątków", "wyjątki"]


def test_markdown_report(ref):
    md = to_markdown(analyze(ref))
    assert md.startswith("# Segmentacja domu IoT – Dom rodzinny")
    for section in ("## Efekt segmentacji", "## Strefy", "## Urządzenia", "## Ścieżki ataku po segmentacji",
                    "## Wyjątki przepływów", "## Przepływy odrzucone (utrata funkcji)",
                    "## Dane wrażliwe wychodzące z domu", "## Rekomendacje", "## Założenia"):
        assert section in md
    assert "| tv | Salon | Smart TV | 5,35 | 8 | I·L·N | S3 | R4 |" in md
    assert "| hub | Salon | Hub Zigbee | 8,50 → 7,05 | 7 | L | S2 | R5 |" in md      # Z huba → najsłabsze ogniwo
    assert "- tv: odtwarzanie z NAS (S3 → NAS (Rdzeń)) – F2:" in md
    assert "| niania | S3 | obraz z kamery, dźwięk z mikrofonu | brak ⚠ |" in md


def test_nftables_contains_exceptions(ref):
    nft = to_nftables(analyze(ref))
    assert nft.startswith("# Strefy: C=vlan10, S1=vlan20, S2=vlan30, S3=vlan40")
    assert "policy drop;" in nft
    assert 'iifname "vlan10" oifname "vlan40" drop' in nft
    assert "tcp dport 445" in nft
    assert "tv: odtwarzanie z NAS" not in nft.split("}\n}")[0]     # odrzucony przepływ nie dostaje accept
    assert "# odrzucony (F2): tv: odtwarzanie z NAS" in nft


def test_json_roundtrip(ref):
    an = analyze(ref)
    data = json.loads(to_json(an))
    assert data["summary"] == an.summary()
    assert data["zones"] == ["S1", "S2", "S3"]
    tv = next(d for d in data["devices"] if d["id"] == "tv")
    assert (tv["zone"], tv["rule"], tv["weak"], tv["valuable"]) == ("S3", "R4", True, True)
    assert ["pralka", "tv"] in data["paths"]["segmented"]["pairs"]
    hub = next(d for d in data["devices"] if d["id"] == "hub")
    assert (hub["Z"], hub["Z_used"], hub["weakest"]) == (8.5, 7.05, "czujnik_drzwi")
    assert len(data["exceptions"]) == data["summary"]["exceptions"]


def test_explain(ref):
    an = analyze(ref)
    ex = an.explain("niania")
    assert (ex["zone"], ex["rule"]) == ("S3", "R3") and "5.1-1" in ex["reason"]
    assert len(ex["blocked"]) == 4 and ex["blocked_rule"] == ex["blocked"]
    assert len(ex["criteria"]) == 6
    assert any(c["provenance"] == "unknown" and c["points"] == 0 for c in ex["criteria"])
    assert ex["weak"] and ex["valuable"] and not ex["core_reach"] and ex["core_reach_flat"]
    assert ex["profile"]["code"] == "I"
    assert ex["sensitive_out"]["weak_channel"] and ex["sensitive_out"]["enc"] == "brak"
    assert [d["key"] for d in ex["sensitive_out"]["data"]] == ["obraz", "dzwiek"]
    tv = {f["type"]: f for f in an.explain("tv")["flows"]}
    assert (tv["nas"]["status"], tv["nas"]["rule"]) == ("odrzucony", "F2")
    assert (tv["cli"]["status"], tv["cli"]["rule"]) == ("wyjątek", "F7")
    assert (tv["cloud"]["status"], tv["cloud"]["rule"]) == ("dozwolony", "F6")
    cam = {f["type"]: f for f in ex["flows"]}
    assert (cam["cloud"]["status"], cam["cloud"]["rule"]) == ("warunkowy", "F5")
    assert tv["nas"]["data"] == [{"key": "multimedia", "label": "multimedia", "sensitive": False}]
    assert set(ex["attackers"]) == {"tv", "pralka", "zarowka_ogrod", "zarowka_sypialnia", "zarowka_gabinet"}
    lock = an.explain("zamek")
    assert lock["attackers"] == [] and lock["attackers_flat"] == 6   # S1 bez słabych urządzeń
    lamp = an.explain("lampa_salon")
    assert lamp["rule"] == "R1" and lamp["zone"] == an.devices["hub"].zone
    nas = an.explain("nas")
    assert nas["core"] is True and nas["weak_with_core_reach"] == [] and nas["rejected_to_core"] == ["tv"]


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
    assert main([str(SCENARIOS / "dom_rodzinny.yaml"), "--format", "nft", "--networks", "2"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("# Strefy: C=vlan10, S1=vlan20, S3=vlan40")


def test_cli_reports_schema_errors(tmp_path, capsys):
    bad = tmp_path / "zly.yaml"
    bad.write_text("rooms: {a: A}\ndevices:\n  - {id: x, archetype: brak, room: a}\n", encoding="utf-8")
    assert main([str(bad)]) == 2
    assert "nieznany archetyp" in capsys.readouterr().err
