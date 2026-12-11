"""Modele żądań API (Pydantic).

Modele opisują tylko strukturę (typy, nazwy pól). Walidację merytoryczną – nieznany archetyp,
pomieszczenie, poziom skali, niedozwolona liczba sieci – robi silnik (`build_scenario`, `with_settings`)
i zwraca komunikaty po polsku. Pola nieustawione w żądaniu nie trafiają do silnika, więc działają
wartości domyślne silnika (a w `modify_devices` – wartości ze scenariusza bazowego).
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Remote = Literal["relay", "vpn", "none"]
FlowType = Literal["cloud", "upd", "cli", "nas"]
AnalysisFormat = Literal["json", "md", "nft"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    def to_raw(self) -> dict[str, Any]:
        """Słownik w formacie pliku scenariusza YAML (tylko pola podane w żądaniu; null = wartość domyślna)."""
        return self.model_dump(by_alias=True, exclude_unset=True, exclude_none=True)


class SettingsIn(_Strict):
    iot_networks: int | None = Field(None, description="liczba sieci IoT na routerze (zgodnie z rubryką: 1–3)")


class DeviceIn(_Strict):
    id: str
    archetype: str = Field(description="klucz archetypu z GET /api/archetypes")
    room: str = Field(description="klucz pomieszczenia z `rooms`")
    remote: Remote | None = Field(None, description="dostęp zdalny; domyślnie relay")
    local: bool | None = Field(None, description="sterowanie lokalne (archetyp z local_control)")
    nas: bool | None = Field(None, description="zapis/odtwarzanie z NAS (archetyp z nas_capable)")
    overrides: dict[str, str] | None = Field(
        None, description="{kryterium: poziom} – stan egzemplarza sprawdzony pomiarem (proweniencja tested)"
    )


class DeviceChange(_Strict):
    """Zmiana urządzenia scenariusza bazowego; zmiana archetypu bez `overrides` kasuje nadpisania."""

    archetype: str | None = None
    room: str | None = None
    remote: Remote | None = None
    local: bool | None = None
    nas: bool | None = None
    overrides: dict[str, str] | None = None


class ScenarioIn(_Strict):
    """Konfiguracja domu w formacie pliku scenariusza (scenarios/*.yaml).

    Pełny scenariusz: `rooms` + `devices` (+ opcjonalnie `name`, `settings`).
    Wariant: `extends` = nazwa scenariusza wbudowanego (GET /api/scenarios) oraz zmiany
    `add_devices` / `remove_devices` / `modify_devices` / `rooms` / `settings`.
    Rubryka i archetypy pochodzą zawsze z katalogu `data/` – API nie czyta plików wskazanych w żądaniu.
    """

    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        json_schema_extra={
            "examples": [
                {"extends": "dom_rodzinny", "modify_devices": {"kamera_ogrod": {"remote": "vpn", "local": True}}},
                {
                    "name": "Kawalerka",
                    "settings": {"iot_networks": 2},
                    "rooms": {"pok": "Pokój"},
                    "devices": [
                        {"id": "telefon", "archetype": "pc", "room": "pok"},
                        {"id": "kamera", "archetype": "cheap_cam", "room": "pok"},
                    ],
                },
            ]
        },
    )

    name: str | None = None
    extends: str | None = Field(None, description="nazwa scenariusza wbudowanego, np. dom_rodzinny")
    settings: SettingsIn | None = None
    rooms: dict[str, str] | None = None
    devices: list[DeviceIn] | None = None
    add_devices: list[DeviceIn] | None = None
    remove_devices: list[str] | None = None
    modify_devices: dict[str, DeviceChange] | None = None

    @model_validator(mode="after")
    def _check_variant_fields(self) -> "ScenarioIn":
        variant = [k for k in ("add_devices", "remove_devices", "modify_devices") if getattr(self, k) is not None]
        if self.extends is None and variant:
            raise ValueError(f"pola {', '.join(variant)} wymagają extends (scenariusza bazowego)")
        if self.extends is not None and self.devices is not None:
            raise ValueError("przy extends podaj zmiany w add_devices / remove_devices / modify_devices, nie devices")
        return self


class ScenarioOptions(_Strict):
    scenario: ScenarioIn
    networks: int | None = Field(None, description="liczba sieci IoT – nadpisuje settings (jak --networks)")


class AnalyzeRequest(ScenarioOptions):
    explain: bool = Field(False, description="dołącz uzasadnienia wszystkich urządzeń (tylko format json)")


class NormalizeRequest(_Strict):
    scenario: ScenarioIn


class DiagramIn(_Strict):
    """Opcje schematu sieci (`app.diagram.DiagramOptions`)."""

    flow_types: list[FlowType] = Field(["cloud", "cli", "nas"], description="typy przepływów na schemacie")
    attacks: bool = Field(True, description="ścieżki ataku")
    flat: bool = Field(False, description="płaska sieć (punkt odniesienia) zamiast segmentacji")
    focus: str | None = Field(None, description="pokaż tylko przepływy i ścieżki ataku tego urządzenia")
    details: bool = Field(True, description="archetyp, Z, K i reguła w etykiecie urządzenia")


class DiagramRequest(ScenarioOptions):
    diagram: DiagramIn = Field(default_factory=DiagramIn)
