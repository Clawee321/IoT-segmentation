"""Przepływy danych urządzeń: wymagane przepływy, profil przepływów i reguły przepływów F1–F7.

Typy przepływów:
  radio – Zigbee do huba (poza siecią IP)
  cloud – chmura producenta (internet)
  upd   – serwery aktualizacji (internet)
  cli   – ruch inicjowany z Rdzenia (sterowanie lokalne, casting, VPN)
  nas   – urządzenie → NAS w Rdzeniu (ruch IoT → Rdzeń)

Każdy przepływ niesie kategorie danych (`data_categories` w rubryce), wyprowadzone z funkcji urządzenia;
hub niesie też dane swoich urządzeń Zigbee.

Reguły przepływów (pierwsza pasująca; docs/model.md §3 – przepływy, §5 – reguły):
  F1  radio Zigbee                                       → radio (tylko do huba)
  F2  do Rdzenia (NAS), urządzenie słabe                 → odrzucony (utrata funkcji)
  F3  do Rdzenia, w strefie są słabe urządzenia          → odrzucony (utrata funkcji)
  F4  do Rdzenia, pozostałe                              → wyjątek (tylko to urządzenie → NAS)
  F5  do chmury z danymi wrażliwymi, szyfrowanie
      słabsze niż najlepszy poziom skali „enc”           → warunkowy (ostrzeżenie prywatności)
  F6  mieści się w polityce strefy                       → dozwolony
  F7  pozostałe poza polityką (np. z Rdzenia do S3)      → wyjątek ograniczony do urządzenia
Kolejność: najpierw ochrona Rdzenia (F2–F4 – przepływ do NAS nigdy nie mieści się w polityce), potem prywatność
danych opuszczających dom (F5), na końcu polityka strefy (F6) i wyjątki (F7).
"""

from __future__ import annotations

from dataclasses import dataclass

from .schema import Device, Scenario, ZonePolicy
from .scoring import effective_value

ALLOWED, CONDITIONAL, EXCEPTION, REJECTED, RADIO = "dozwolony", "warunkowy", "wyjątek", "odrzucony", "radio"

FLOW_RULES = {
    "F1": "radio Zigbee → tylko do huba, poza siecią IP",
    "F2": "do Rdzenia, urządzenie słabe → odrzucony (utrata funkcji)",
    "F3": "do Rdzenia, w strefie są słabe urządzenia → odrzucony (utrata funkcji)",
    "F4": "do Rdzenia, pozostałe → wyjątek tylko dla tego urządzenia",
    "F5": "do chmury z danymi wrażliwymi przez słabo szyfrowany kanał → warunkowy",
    "F6": "mieści się w polityce strefy → dozwolony",
    "F7": "pozostałe poza polityką strefy → wyjątek tylko dla tego urządzenia",
}


@dataclass(frozen=True)
class Flow:
    type: str
    label: str
    port: str
    data: tuple[str, ...] = ()   # kategorie danych niesionych przez przepływ


@dataclass(frozen=True)
class FlowProfile:
    """Profil przepływów urządzenia – wejście reguł przydziału."""

    internet: bool     # przepływ do chmury producenta (poza aktualizacjami)
    from_core: bool    # ruch inicjowany z Rdzenia
    to_core: bool      # zapis/odczyt z NAS w Rdzeniu

    @classmethod
    def of(cls, flows: tuple[Flow, ...]) -> "FlowProfile":
        types = {f.type for f in flows}
        return cls("cloud" in types, "cli" in types, "nas" in types)

    @property
    def code(self) -> str:
        """Skrót do raportu: I – internet, L – z Rdzenia, N – do NAS (np. „I·L”, „–”)."""
        return "·".join(c for c, on in (("I", self.internet), ("L", self.from_core), ("N", self.to_core)) if on) or "–"


@dataclass(frozen=True)
class FlowDecision:
    flow: Flow
    status: str     # dozwolony | warunkowy | wyjątek | odrzucony | radio
    rule: str       # F1–F7
    reason: str


def data_of(scn: Scenario, device: Device) -> tuple[str, ...]:
    """Kategorie danych urządzenia (w kolejności rubryki); hub dodaje dane swoich urządzeń Zigbee."""
    caps = scn.rubric.capabilities
    keys = {caps[c].data for c in scn.arch(device).capabilities if caps[c].data}
    hub = next((d for d in scn.devices if scn.arch(d).hub), None)
    if hub is not None and hub.id == device.id:
        for d in scn.devices:
            if scn.arch(d).is_zigbee:
                keys |= {caps[c].data for c in scn.arch(d).capabilities if caps[c].data}
    return tuple(k for k in scn.rubric.data_categories if k in keys)


def required_flows(scn: Scenario, device: Device) -> tuple[Flow, ...]:
    a = scn.arch(device)
    if a.core:
        return ()
    data = data_of(scn, device)
    if a.is_zigbee:
        return (Flow("radio", "sieć Zigbee do huba", "IEEE 802.15.4", data),)
    out: list[Flow] = []
    if a.cloud == "only" or (a.cloud == "hybrid" and device.remote == "relay"):
        out.append(Flow(
            "cloud",
            "chmura producenta (funkcje podstawowe)" if a.cloud == "only" else "zdalny dostęp przez chmurę producenta",
            "tcp/443", data,
        ))
    if a.cloud == "hybrid" and device.remote == "vpn":
        out.append(Flow("cli", "dostęp zdalny przez VPN domowy (z Rdzenia)", "VPN → LAN", data))
    # Aktualizacje z wartości efektywnej: „unknown” → najgorsza wartość (brak aktualizacji). Oprogramowanie, nie dane.
    if "upd" in scn.rubric.criteria and effective_value(scn, device, "upd") == "auto":
        out.append(Flow("upd", "pobieranie aktualizacji", "tcp/443"))
    if a.core_client:
        out.append(Flow("cli", a.core_client_label or "wykrywanie z Rdzenia (mDNS)", "mDNS + tcp", data))
    if a.local_control and device.local:
        out.append(Flow("cli", "sterowanie i podgląd lokalny", "tcp/554 RTSP" if a.has_video else "API lokalne", data))
    if a.nas_capable and device.nas:
        nas_data = ("obraz",) if a.has_video else ("multimedia",)
        out.append(Flow("nas", "zapis nagrań na NAS" if a.has_video else "odtwarzanie z NAS", "tcp/445",
                        tuple(k for k in nas_data if k in scn.rubric.data_categories)))
    return tuple(out)


def in_policy(flow: Flow, policy: ZonePolicy) -> bool:
    """Czy przepływ mieści się w polityce strefy (przepływ do Rdzenia nigdy się nie mieści)."""
    if flow.type == "nas":
        return False
    return policy.allows.get(flow.type, False)


def decide(flow: Flow, zone: str, policy: ZonePolicy | None, *, weak: bool, weak_neighbours: list[str],
           sensitive: tuple[str, ...] = (), weak_enc: str | None = None) -> FlowDecision:
    """Status przepływu urządzenia w strefie (reguły F1–F7, pierwsza pasująca).

    `weak` – czy samo urządzenie jest słabe; `weak_neighbours` – inne słabe urządzenia w jego strefie;
    `sensitive` – wrażliwe kategorie danych przepływu; `weak_enc` – etykieta poziomu „enc”, gdy słabszy niż najlepszy.
    """
    if flow.type == "radio" or policy is None:
        return FlowDecision(flow, RADIO, "F1", "radio Zigbee – łączy się tylko z hubem, poza siecią IP")
    if flow.type == "nas":
        if weak:
            return FlowDecision(flow, REJECTED, "F2",
                                "do Rdzenia odrzucony – urządzenie jest słabe; przejęte otworzyłoby drogę do NAS")
        if weak_neighbours:
            names = ", ".join(i.replace("_", " ") for i in weak_neighbours)
            return FlowDecision(flow, REJECTED, "F3",
                                f"do Rdzenia odrzucony – w strefie {zone} są słabe urządzenia ({names}); "
                                f"wyjątek otworzyłby im drogę do Rdzenia")
        return FlowDecision(flow, EXCEPTION, "F4",
                            f"do Rdzenia – urządzenie nie jest słabe, a strefa {zone} nie ma słabych urządzeń; "
                            f"wyjątek tylko z adresu urządzenia do NAS")
    if flow.type == "cloud" and sensitive and weak_enc is not None:
        return FlowDecision(flow, CONDITIONAL, "F5",
                            f"dane wrażliwe ({', '.join(sensitive)}) opuszczają dom przy szyfrowaniu: {weak_enc} – "
                            f"segmentacja ich nie chroni")
    if in_policy(flow, policy):
        return FlowDecision(flow, ALLOWED, "F6", f"mieści się w polityce strefy {zone}")
    return FlowDecision(flow, EXCEPTION, "F7",
                        f"poza polityką strefy {zone} – wyjątek tylko dla tego urządzenia ({exception_direction(flow, zone)})")


def exception_direction(flow: Flow, zone: str) -> str:
    if flow.type == "cli":
        return f"Rdzeń → {zone}"
    if flow.type == "nas":
        return f"{zone} → NAS (Rdzeń)"
    return f"{zone} → internet"
