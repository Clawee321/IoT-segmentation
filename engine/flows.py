"""Wymagane przepływy urządzeń i wyjątki od polityki domyślnej „deny” strefy.

Typy przepływów:
  radio – Zigbee do huba (poza siecią IP, nigdy nie jest wyjątkiem)
  cloud – chmura producenta (internet)
  upd   – serwery aktualizacji (internet)
  cli   – ruch inicjowany z Rdzenia (sterowanie lokalne, casting, VPN)
  nas   – urządzenie → NAS w Rdzeniu (ruch IoT → Rdzeń, zawsze wyjątek)
"""

from __future__ import annotations

from dataclasses import dataclass

from .schema import Device, Scenario, ZonePolicy
from .scoring import attribute, effective_value


@dataclass(frozen=True)
class Flow:
    type: str
    label: str
    port: str


def required_flows(scn: Scenario, device: Device) -> tuple[Flow, ...]:
    a = scn.arch(device)
    if a.core:
        return ()
    if a.is_zigbee:
        return (Flow("radio", "sieć Zigbee do huba", "IEEE 802.15.4"),)
    out: list[Flow] = []
    if a.cloud == "only" or (a.cloud == "hybrid" and device.remote == "relay"):
        out.append(
            Flow(
                "cloud",
                "chmura producenta (funkcje podstawowe)" if a.cloud == "only" else "zdalny dostęp przez chmurę producenta",
                "tcp/443",
            )
        )
    if a.cloud == "hybrid" and device.remote == "vpn":
        out.append(Flow("cli", "dostęp zdalny przez VPN domowy (z Rdzenia)", "VPN → LAN"))
    if "upd" in scn.rubric.criteria:
        if scn.rubric.model.options.unknown_in_flows:
            upd = effective_value(scn, device, "upd")  # P1: unknown → najgorsza wartość (brak aktualizacji)
        else:
            upd = attribute(scn, device, "upd")[0]      # prototyp: wartość deklarowana
        if upd == "auto":
            out.append(Flow("upd", "pobieranie aktualizacji", "tcp/443"))
    if a.core_client:
        out.append(Flow("cli", a.core_client_label or "wykrywanie z Rdzenia (mDNS)", "mDNS + tcp"))
    if a.local_control and device.local:
        out.append(Flow("cli", "sterowanie i podgląd lokalny", "tcp/554 RTSP" if a.has_video else "API lokalne"))
    if a.nas_capable and device.nas:
        out.append(Flow("nas", "zapis nagrań na NAS" if a.has_video else "odtwarzanie z NAS", "tcp/445"))
    return tuple(out)


def is_exception(flow: Flow, policy: ZonePolicy) -> bool:
    """Czy przepływ wymaga wyjątku od polityki strefy."""
    if flow.type == "nas":
        return True
    if flow.type == "radio":
        return False
    return not policy.allows.get(flow.type, False)


def exception_direction(flow: Flow, zone: str) -> str:
    if flow.type == "cli":
        return f"Rdzeń → {zone}"
    if flow.type == "nas":
        return f"{zone} → NAS (Rdzeń)"
    return f"{zone} → internet"
