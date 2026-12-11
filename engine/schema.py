"""Schemat danych frameworku: rubryka, archetypy, scenariusz (konfiguracja domu).

Ładowanie z YAML i walidacja. Komunikaty błędów i ostrzeżeń są po polsku.
Brakujące pole `source` nie jest błędem: wartość zostaje oznaczona jako ZAŁOŻENIE
i trafia do listy ostrzeżeń.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from enum import Enum
from pathlib import Path
from typing import Any, Mapping

import yaml

ASSUMPTION = "ZAŁOŻENIE"
DATA_DIR = Path(__file__).resolve().parent.parent / "data"

CONNECTIVITY = ("wifi", "eth", "zigbee")
CLOUD_MODES = ("only", "hybrid")
REMOTE_MODES = ("relay", "vpn", "none")
FLOW_TYPES = ("cloud", "upd", "cli")


class SchemaError(ValueError):
    """Niepoprawne dane wejściowe. `errors` zawiera wszystkie znalezione problemy."""

    def __init__(self, errors: list[str]):
        self.errors = list(errors)
        super().__init__("Błędy w danych wejściowych:\n- " + "\n- ".join(self.errors))


class Provenance(str, Enum):
    """Pochodzenie wartości atrybutu."""

    DECLARED = "declared"
    TESTED = "tested"
    ASSUMED = "assumed"
    UNKNOWN = "unknown"

    @property
    def label(self) -> str:
        return {"declared": "deklarowane", "tested": "sprawdzone", "assumed": "założone", "unknown": "nieznane"}[
            self.value
        ]


@dataclass(frozen=True)
class Sourced:
    """Wartość liczbowa ze źródłem."""

    value: float
    source: str

    @property
    def is_assumption(self) -> bool:
        return self.source.strip().upper().startswith(ASSUMPTION)


@dataclass(frozen=True)
class ScaleLevel:
    key: str
    points: float
    label: str
    source: str
    note: str | None = None  # odniesienie poziomu do wymagań źródła (np. provisions EN 303 645)
    violates: str | None = None  # niespełnione wymaganie obowiązkowe (M) EN 303 645 – reguła R3 (blokada)


@dataclass(frozen=True)
class Criterion:
    key: str
    label: str
    source: str
    weight: Sourced
    levels: dict[str, ScaleLevel]
    refs: tuple[str, ...] = ()  # źródła uzupełniające: procedury testów, przykłady, CRA

    @property
    def worst_key(self) -> str:
        """Poziom o najmniejszej liczbie punktów (pierwszy przy remisie) – wartość dla `unknown`."""
        return min(self.levels.values(), key=lambda lv: lv.points).key


@dataclass(frozen=True)
class Capability:
    key: str
    points: float
    label: str
    source: str
    data: str | None = None   # kategoria danych niesionych przez przepływy urządzenia z tą funkcją


@dataclass(frozen=True)
class DataCategory:
    key: str
    label: str
    sensitive: bool           # dane osobowe (EN 303 645 §5.8) – raport pokazuje ich wypływ do chmury
    source: str


@dataclass(frozen=True)
class ZonePolicy:
    key: str
    label: str
    vlan: int
    iot: bool
    description: str
    allows: dict[str, bool]


@dataclass(frozen=True)
class Rubric:
    criteria: dict[str, Criterion]
    capabilities: dict[str, Capability]
    data_categories: dict[str, DataCategory]
    s1_gate: Sourced
    target_threshold: Sourced
    near_gate_margin: Sourced
    zones: dict[str, ZonePolicy]
    zone_policy_source: str
    networks: dict[int, tuple[str, ...]]
    warnings: tuple[str, ...] = ()
    zone_policy_refs: tuple[str, ...] = ()


@dataclass(frozen=True)
class Attribute:
    value: str
    provenance: Provenance
    note: str | None = None


@dataclass(frozen=True)
class Archetype:
    key: str
    name: str
    connectivity: str
    cloud: str | None
    capabilities: tuple[str, ...]
    attributes: dict[str, Attribute]
    core: bool = False
    hub: bool = False
    local_control: bool = False
    nas_capable: bool = False
    core_client: bool = False
    core_client_label: str | None = None

    @property
    def is_zigbee(self) -> bool:
        return self.connectivity == "zigbee"

    @property
    def has_video(self) -> bool:
        return "video" in self.capabilities


@dataclass(frozen=True)
class Device:
    id: str
    archetype: str
    room: str
    remote: str = "relay"
    local: bool = False
    nas: bool = False
    overrides: dict[str, str] = field(default_factory=dict)

    @property
    def label(self) -> str:
        return self.id.replace("_", " ")


@dataclass(frozen=True)
class Settings:
    iot_networks: int = 3


@dataclass(frozen=True)
class Scenario:
    name: str
    rubric: Rubric
    archetypes: dict[str, Archetype]
    rooms: dict[str, str]
    devices: tuple[Device, ...]
    settings: Settings
    warnings: tuple[str, ...] = ()
    path: Path | None = None

    def arch(self, device: Device) -> Archetype:
        return self.archetypes[device.archetype]

    def device(self, device_id: str) -> Device:
        for d in self.devices:
            if d.id == device_id:
                return d
        raise KeyError(device_id)

    def with_settings(self, *, iot_networks: int | None = None) -> "Scenario":
        if iot_networks is None:
            return self
        new = Settings(iot_networks=int(iot_networks))
        _check_settings(new, self.rubric)
        return replace(self, settings=new)

    @property
    def available_zones(self) -> tuple[str, ...]:
        return self.rubric.networks[self.settings.iot_networks]


# ---------------------------------------------------------------------------
# Ładowanie
# ---------------------------------------------------------------------------


def _read_yaml(path: Path) -> Any:
    try:
        with open(path, encoding="utf-8") as fh:
            return yaml.safe_load(fh)
    except FileNotFoundError:
        raise SchemaError([f"Nie znaleziono pliku: {path}"]) from None
    except yaml.YAMLError as exc:
        raise SchemaError([f"Niepoprawny YAML w {path}: {exc}"]) from None


class _Ctx:
    """Zbiera błędy i ostrzeżenia podczas ładowania."""

    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def source(self, obj: Mapping[str, Any], where: str) -> str:
        src = obj.get("source") if isinstance(obj, Mapping) else None
        if src is None or not str(src).strip():
            self.warnings.append(f"{where}: brak źródła – oznaczono jako {ASSUMPTION}")
            return ASSUMPTION
        return str(src)

    def number(self, value: Any, where: str, lo: float | None = None, hi: float | None = None) -> float:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            self.errors.append(f"{where}: oczekiwano liczby, jest {value!r}")
            return 0.0
        if (lo is not None and value < lo) or (hi is not None and value > hi):
            self.errors.append(f"{where}: wartość {value} poza zakresem [{lo}, {hi}]")
        return value

    def sourced(self, obj: Any, where: str, lo: float | None = None, hi: float | None = None) -> Sourced:
        if isinstance(obj, Mapping):
            return Sourced(self.number(obj.get("value"), where, lo, hi), self.source(obj, where))
        # Sama liczba bez źródła.
        return Sourced(self.number(obj, where, lo, hi), self.source({}, where))

    def mapping(self, obj: Any, where: str) -> Mapping[str, Any]:
        if not isinstance(obj, Mapping):
            self.errors.append(f"{where}: oczekiwano słownika")
            return {}
        return obj

    def str_list(self, obj: Any, where: str) -> tuple[str, ...]:
        if obj is None:
            return ()
        if not isinstance(obj, list) or not all(isinstance(x, str) and x.strip() for x in obj):
            self.errors.append(f"{where}: oczekiwano listy niepustych tekstów")
            return ()
        return tuple(obj)

    def raise_if_errors(self) -> None:
        if self.errors:
            raise SchemaError(self.errors)


def load_rubric(path: str | Path | None = None) -> Rubric:
    path = Path(path) if path else DATA_DIR / "rubric.yaml"
    raw = _read_yaml(path)
    ctx = _Ctx()
    raw = ctx.mapping(raw, str(path))

    criteria: dict[str, Criterion] = {}
    for key, c in ctx.mapping(raw.get("criteria"), "criteria").items():
        where = f"kryterium {key}"
        c = ctx.mapping(c, where)
        levels: dict[str, ScaleLevel] = {}
        for lk, lv in ctx.mapping(c.get("scale"), f"{where}.scale").items():
            lv = ctx.mapping(lv, f"{where}.scale.{lk}")
            levels[str(lk)] = ScaleLevel(
                key=str(lk),
                points=ctx.number(lv.get("points"), f"{where}.scale.{lk}.points", 0, 10),
                label=str(lv.get("label", lk)),
                source=ctx.source(lv, f"{where}.scale.{lk}"),
                note=lv.get("note"),
                violates=lv.get("violates"),
            )
            if lv.get("violates") is not None and not (isinstance(lv["violates"], str) and lv["violates"].strip()):
                ctx.errors.append(f"{where}.scale.{lk}.violates: oczekiwano numeru provision (tekst)")
        if not levels:
            ctx.errors.append(f"{where}: pusta skala")
        criteria[str(key)] = Criterion(
            key=str(key),
            label=str(c.get("label", key)),
            source=ctx.source(c, where),
            weight=ctx.sourced(c.get("weight"), f"{where}.weight", 0, None),
            levels=levels,
            refs=ctx.str_list(c.get("refs"), f"{where}.refs"),
        )
    if not criteria:
        ctx.errors.append("rubryka: brak kryteriów")
    elif sum(c.weight.value for c in criteria.values()) <= 0:
        ctx.errors.append("rubryka: suma wag kryteriów musi być dodatnia")

    data_categories: dict[str, DataCategory] = {}
    for key, dc in ctx.mapping(raw.get("data_categories") or {}, "data_categories").items():
        where = f"kategoria danych {key}"
        dc = ctx.mapping(dc, where)
        sensitive = dc.get("sensitive", False)
        if not isinstance(sensitive, bool):
            ctx.errors.append(f"{where}.sensitive: oczekiwano true/false")
            sensitive = False
        data_categories[str(key)] = DataCategory(str(key), str(dc.get("label", key)), sensitive, ctx.source(dc, where))

    capabilities: dict[str, Capability] = {}
    for key, cap in ctx.mapping(raw.get("capabilities"), "capabilities").items():
        where = f"funkcja {key}"
        cap = ctx.mapping(cap, where)
        data = cap.get("data")
        if data is not None and data not in data_categories:
            ctx.errors.append(f"{where}.data: nieznana kategoria danych „{data}” (brak w data_categories)")
        capabilities[str(key)] = Capability(
            key=str(key),
            points=ctx.number(cap.get("points"), f"{where}.points", 0, 10),
            label=str(cap.get("label", key)),
            source=ctx.source(cap, where),
            data=None if data is None else str(data),
        )

    zones: dict[str, ZonePolicy] = {}
    for key, z in ctx.mapping(raw.get("zones"), "zones").items():
        where = f"strefa {key}"
        z = ctx.mapping(z, where)
        iot = bool(z.get("iot", True))
        allows_raw = z.get("allows") or {}
        allows = {t: bool(allows_raw.get(t, False)) for t in FLOW_TYPES}
        if iot and set(allows_raw) - set(FLOW_TYPES):
            ctx.errors.append(f"{where}.allows: nieznane typy przepływów {sorted(set(allows_raw) - set(FLOW_TYPES))}")
        zones[str(key)] = ZonePolicy(
            key=str(key),
            label=str(z.get("label", key)),
            vlan=int(ctx.number(z.get("vlan"), f"{where}.vlan", 1, 4094)),
            iot=iot,
            description=str(z.get("description", "")),
            allows=allows,
        )
    if "C" not in zones or zones["C"].iot:
        ctx.errors.append("zones: wymagana strefa Rdzenia „C” z iot: false")
    for z in ("S1", "S2", "S3"):
        if z not in zones or not zones[z].iot:
            ctx.errors.append(f"zones: reguły przydziału wymagają strefy IoT „{z}”")

    networks: dict[int, tuple[str, ...]] = {}
    for k, zs in ctx.mapping(raw.get("networks"), "networks").items():
        try:
            n = int(k)
        except (TypeError, ValueError):
            ctx.errors.append(f"networks: klucz {k!r} nie jest liczbą")
            continue
        zs = tuple(str(z) for z in (zs or ()))
        for z in zs:
            if z not in zones or not zones[z].iot:
                ctx.errors.append(f"networks.{n}: „{z}” nie jest strefą IoT")
        if not zs:
            ctx.errors.append(f"networks.{n}: pusta lista stref")
        elif "S3" not in zs:
            ctx.errors.append(f"networks.{n}: brak strefy S3 (strefa zapasowa reguł przydziału)")
        networks[n] = zs

    zone_policy_refs = ctx.str_list(raw.get("zone_policy_refs"), "zone_policy_refs")
    ctx.raise_if_errors()
    return Rubric(
        criteria=criteria,
        capabilities=capabilities,
        data_categories=data_categories,
        s1_gate=ctx.sourced(raw.get("s1_gate"), "s1_gate", 0, 10),
        target_threshold=ctx.sourced(raw.get("target_threshold"), "target_threshold", 0, 10),
        near_gate_margin=ctx.sourced(raw.get("near_gate_margin"), "near_gate_margin", 0, 10),
        zones=zones,
        zone_policy_source=ctx.source({"source": raw.get("zone_policy_source")}, "polityka stref"),
        networks=networks,
        warnings=tuple(ctx.warnings),
        zone_policy_refs=zone_policy_refs,
    )


def _flag(ctx: _Ctx, obj: Mapping[str, Any], key: str, where: str) -> bool:
    val = obj.get(key, False)
    if not isinstance(val, bool):
        ctx.errors.append(f"{where}.{key}: oczekiwano true/false")
        return False
    return val


def load_archetypes(path: str | Path | None, rubric: Rubric) -> dict[str, Archetype]:
    path = Path(path) if path else DATA_DIR / "archetypes.yaml"
    raw = _read_yaml(path)
    ctx = _Ctx()
    raw = ctx.mapping(raw, str(path))
    out: dict[str, Archetype] = {}
    for key, a in ctx.mapping(raw.get("archetypes"), "archetypes").items():
        where = f"archetyp {key}"
        a = ctx.mapping(a, where)
        conn = a.get("connectivity")
        if conn not in CONNECTIVITY:
            ctx.errors.append(f"{where}: connectivity musi być jednym z {CONNECTIVITY}, jest {conn!r}")
        core = _flag(ctx, a, "core", where)
        cloud = a.get("cloud")
        if cloud is not None and cloud not in CLOUD_MODES:
            ctx.errors.append(f"{where}: cloud musi być jednym z {CLOUD_MODES}, jest {cloud!r}")
        if cloud is None and not core and conn in ("wifi", "eth"):
            ctx.errors.append(f"{where}: urządzenie IP spoza Rdzenia wymaga pola cloud (only | hybrid)")
        caps = a.get("capabilities") or []
        if not isinstance(caps, list) or not caps:
            ctx.errors.append(f"{where}: capabilities musi być niepustą listą")
            caps = []
        for c in caps:
            if c not in rubric.capabilities:
                ctx.errors.append(f"{where}: nieznana funkcja „{c}” (brak w rubryce)")
        attrs: dict[str, Attribute] = {}
        raw_attrs = ctx.mapping(a.get("attributes"), f"{where}.attributes")
        for ck, crit in rubric.criteria.items():
            at = raw_attrs.get(ck)
            if not isinstance(at, Mapping):
                ctx.errors.append(f"{where}: brak atrybutu „{ck}” (value + provenance)")
                continue
            val = str(at.get("value"))
            if val not in crit.levels:
                ctx.errors.append(f"{where}.{ck}: wartość „{val}” spoza skali {list(crit.levels)}")
            try:
                prov = Provenance(at.get("provenance"))
            except ValueError:
                ctx.errors.append(
                    f"{where}.{ck}: provenance musi być jednym z {[p.value for p in Provenance]}"
                )
                prov = Provenance.UNKNOWN
            attrs[ck] = Attribute(val, prov, at.get("note"))
        extra = set(raw_attrs) - set(rubric.criteria)
        if extra:
            ctx.errors.append(f"{where}: atrybuty spoza rubryki {sorted(extra)}")
        is_hub = _flag(ctx, a, "hub", where)
        if is_hub and conn == "zigbee":
            ctx.errors.append(f"{where}: hub musi mieć łączność IP (wifi/eth)")
        out[str(key)] = Archetype(
            key=str(key),
            name=str(a.get("name", key)),
            connectivity=str(conn),
            cloud=cloud,
            capabilities=tuple(caps),
            attributes=attrs,
            core=core,
            hub=is_hub,
            local_control=_flag(ctx, a, "local_control", where),
            nas_capable=_flag(ctx, a, "nas_capable", where),
            core_client=_flag(ctx, a, "core_client", where),
            core_client_label=a.get("core_client_label"),
        )
    ctx.raise_if_errors()
    return out


def _check_settings(s: Settings, rubric: Rubric) -> None:
    errs = []
    if s.iot_networks not in rubric.networks:
        errs.append(f"settings.iot_networks: dozwolone wartości {sorted(rubric.networks)}, jest {s.iot_networks}")
    if errs:
        raise SchemaError(errs)


def _merge_scenario(raw: dict[str, Any], base_dir: Path, seen: tuple[Path, ...]) -> dict[str, Any]:
    """Rozwija `extends`: wariant = scenariusz bazowy + zmiany."""
    if "extends" not in raw:
        raw = dict(raw)
        raw["_base_dir"] = base_dir
        return raw
    base_path = (base_dir / raw["extends"]).resolve()
    if base_path in seen:
        raise SchemaError([f"Cykliczne extends: {base_path}"])
    base_raw = _read_yaml(base_path)
    if not isinstance(base_raw, Mapping):
        raise SchemaError([f"{base_path}: oczekiwano słownika"])
    merged = _merge_scenario(dict(base_raw), base_path.parent, seen + (base_path,))
    errors: list[str] = []
    for key in ("name", "rubric", "archetypes", "rooms"):
        if key in raw:
            merged[key] = raw[key]
            if key in ("rubric", "archetypes"):
                merged[key] = str((base_dir / raw[key]).resolve())
    if "settings" in raw:
        merged["settings"] = {**(merged.get("settings") or {}), **raw["settings"]}
    devices = [dict(d) for d in merged.get("devices") or []]
    remove = set(raw.get("remove_devices") or [])
    missing = remove - {d.get("id") for d in devices}
    errors += [f"remove_devices: brak urządzenia „{i}” w scenariuszu bazowym" for i in sorted(missing)]
    devices = [d for d in devices if d.get("id") not in remove]
    for dev_id, changes in (raw.get("modify_devices") or {}).items():
        match = [d for d in devices if d.get("id") == dev_id]
        if not match:
            errors.append(f"modify_devices: brak urządzenia „{dev_id}” w scenariuszu bazowym")
            continue
        changes = dict(changes or {})
        if "archetype" in changes and "overrides" not in changes:
            # Jak w prototypie: zmiana archetypu kasuje nadpisania egzemplarza.
            changes["overrides"] = {}
        match[0].update(changes)
    devices += [dict(d) for d in raw.get("add_devices") or []]
    if errors:
        raise SchemaError(errors)
    merged["devices"] = devices
    return merged


def merge_scenario(raw: Mapping[str, Any], base_dir: str | Path) -> dict[str, Any]:
    """Rozwija `extends` w scenariuszu podanym jako słownik (np. z API); plik bazowy względem `base_dir`.

    Wynik można przekazać do `build_scenario`. Bez `extends` zwraca kopię słownika.
    """
    return _merge_scenario(dict(raw), Path(base_dir).resolve(), ())


def load_scenario(path: str | Path) -> Scenario:
    """Wczytuje scenariusz (konfigurację domu) razem z rubryką i archetypami."""
    path = Path(path).resolve()
    raw = _read_yaml(path)
    if not isinstance(raw, Mapping):
        raise SchemaError([f"{path}: oczekiwano słownika"])
    raw = _merge_scenario(dict(raw), path.parent, (path,))
    base_dir: Path = raw.get("_base_dir", path.parent)

    def _resolve(key: str, default: Path) -> Path:
        val = raw.get(key)
        if not val:
            return default
        p = Path(val)
        return p if p.is_absolute() else (base_dir / p).resolve()

    rubric = load_rubric(_resolve("rubric", DATA_DIR / "rubric.yaml"))
    archetypes = load_archetypes(_resolve("archetypes", DATA_DIR / "archetypes.yaml"), rubric)
    return build_scenario(raw, rubric, archetypes, path=path)


def build_scenario(
    raw: Mapping[str, Any],
    rubric: Rubric,
    archetypes: dict[str, Archetype],
    path: Path | None = None,
) -> Scenario:
    """Buduje i waliduje scenariusz ze słownika (np. z YAML albo z GUI)."""
    ctx = _Ctx()
    rooms = {str(k): str(v) for k, v in ctx.mapping(raw.get("rooms"), "rooms").items()}
    if not rooms:
        ctx.errors.append("scenariusz: brak pomieszczeń (rooms)")

    s_raw = raw.get("settings") or {}
    s_raw = ctx.mapping(s_raw, "settings")
    unknown = set(s_raw) - {"iot_networks"}
    if unknown:
        ctx.errors.append(f"settings: nieznane ustawienia {sorted(unknown)} (dozwolone: iot_networks)")
    settings = Settings(iot_networks=int(ctx.number(s_raw.get("iot_networks", 3), "settings.iot_networks")))
    if settings.iot_networks not in rubric.networks:
        ctx.errors.append(f"settings.iot_networks: dozwolone wartości {sorted(rubric.networks)}")

    devices: list[Device] = []
    ids: set[str] = set()
    for i, d in enumerate(raw.get("devices") or []):
        where = f"urządzenie #{i + 1}"
        d = ctx.mapping(d, where)
        dev_id = str(d.get("id", "")).strip()
        if not dev_id:
            ctx.errors.append(f"{where}: brak id")
            continue
        where = f"urządzenie {dev_id}"
        if dev_id in ids:
            ctx.errors.append(f"{where}: powtórzone id")
            continue
        ids.add(dev_id)
        a_key = d.get("archetype")
        arch = archetypes.get(a_key)
        if arch is None:
            ctx.errors.append(f"{where}: nieznany archetyp „{a_key}”")
        room = d.get("room")
        if room not in rooms:
            ctx.errors.append(f"{where}: nieznane pomieszczenie „{room}”")
        remote = d.get("remote", "relay")
        if remote not in REMOTE_MODES:
            ctx.errors.append(f"{where}: remote musi być jednym z {REMOTE_MODES}")
        local = _flag(ctx, d, "local", where)
        nas = _flag(ctx, d, "nas", where)
        if arch is not None:
            if local and not arch.local_control:
                ctx.errors.append(f"{where}: archetyp „{arch.key}” nie ma trybu lokalnego (local)")
            if nas and not arch.nas_capable:
                ctx.errors.append(f"{where}: archetyp „{arch.key}” nie obsługuje NAS (nas)")
        overrides: dict[str, str] = {}
        for ck, val in ctx.mapping(d.get("overrides") or {}, f"{where}.overrides").items():
            crit = rubric.criteria.get(ck)
            if crit is None:
                ctx.errors.append(f"{where}.overrides: nieznane kryterium „{ck}”")
            elif str(val) not in crit.levels:
                ctx.errors.append(f"{where}.overrides.{ck}: wartość „{val}” spoza skali {list(crit.levels)}")
            else:
                overrides[ck] = str(val)
        devices.append(
            Device(id=dev_id, archetype=str(a_key), room=str(room), remote=str(remote), local=local, nas=nas,
                   overrides=overrides)
        )
    ctx.raise_if_errors()

    # Ostrzeżenia o spójności całego systemu.
    hubs = [d for d in devices if archetypes[d.archetype].hub]
    zigbee = [d for d in devices if archetypes[d.archetype].is_zigbee]
    if zigbee and not hubs:
        ctx.warnings.append(
            "Urządzenia Zigbee bez huba: " + ", ".join(d.id for d in zigbee) + " – izolowane radiowo (strefa X)"
        )
    if len(hubs) > 1:
        ctx.warnings.append(
            f"Więcej niż jeden hub ({', '.join(d.id for d in hubs)}): urządzenia Zigbee dziedziczą strefę "
            f"pierwszego ({hubs[0].id})"
        )
    nas_users = [d for d in devices if d.nas]
    has_nas = any(archetypes[d.archetype].core and "data" in archetypes[d.archetype].capabilities for d in devices)
    if nas_users and not has_nas:
        ctx.warnings.append(
            "Urządzenia korzystają z NAS, ale w Rdzeniu nie ma NAS: " + ", ".join(d.id for d in nas_users)
        )
    return Scenario(
        name=str(raw.get("name", path.stem if path else "scenariusz")),
        rubric=rubric,
        archetypes=archetypes,
        rooms=rooms,
        devices=tuple(devices),
        settings=settings,
        warnings=tuple(rubric.warnings) + tuple(ctx.warnings),
        path=path,
    )
