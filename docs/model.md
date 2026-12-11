# Model oceny i segmentacji – opis silnika

Dokument opisuje model zaimplementowany w `engine/`. Każda zmiana wzoru, wagi lub reguły wymaga
aktualizacji tego pliku i testów (zob. CLAUDE.md).

Wartości liczbowe są danymi, nie kodem: `data/rubric.yaml` (kryteria, skale, wagi, współczynniki,
polityka stref) i `data/archetypes.yaml` (archetypy urządzeń). Każda z nich ma pole `source`;
wartości bez źródła zewnętrznego są oznaczone jako **ZAŁOŻENIE**. Zestawienie źródeł, stan ich
weryfikacji i zmiany EN 303 645 V2.1.1 → V3.1.3: `docs/sources.md`.

Pola uzasadnień (nie wpływają na wynik, są w `explain()` dla raportu i GUI):

- kryterium: `source` (klauzula i provisions EN 303 645 V3.1.3), `refs` (grupy testów TS 103 701,
  przykłady TR 103 621, CRA);
- poziom skali: `note` – interpretacja poziomu przez provisions normy (ZAŁOŻENIE autorów);
- atrybut archetypu: `note` – warunek archetypu (`declared`) albo podstawa hipotezy (`assumed`)
  i sposób weryfikacji;
- polityka stref: `zone_policy_source`, `zone_policy_refs` (RFC 8520, NIST SP 1800-15B, Y.2060).

## 1. Wejście

- **Rubryka** – 6 kryteriów osi Z (waga, skala 0–10 z etykietami), punkty funkcji (oś K), próg Z dla S1,
  współczynniki modelu, polityka stref, strefy dostępne przy 1–3 sieciach IoT.
- **Archetypy** – klasy urządzeń (nie produkty): łączność (wifi/eth/zigbee), tryb chmury (only/hybrid),
  funkcje, flagi (Rdzeń, hub, tryb lokalny, NAS, ruch z Rdzenia), atrybuty z proweniencją.
- **Scenariusz** – pomieszczenia, urządzenia (archetyp, pomieszczenie, dostęp zdalny relay/vpn/none,
  tryb lokalny, NAS, nadpisania atrybutów egzemplarza), ustawienia: λ i liczba sieci IoT.
  Warianty dziedziczą po scenariuszu bazowym (`extends`, `modify_devices`, `add_devices`, `remove_devices`).

Proweniencja atrybutu: `declared` (dokumentacja producenta), `tested` (własny pomiar; nadpisanie egzemplarza),
`assumed` (literatura, hipoteza), `unknown` → **najgorsza wartość skali**.

## 2. Ocena urządzenia

| Symbol | Wzór | Źródło współczynników |
|---|---|---|
| Z | Σ wᵢ·pᵢ / Σ wᵢ, pᵢ – punkty wartości efektywnej kryterium | kryteria: EN 303 645 V3.1.3 §5.1, §5.2, §5.3, §5.5/§5.8, §5.6, §5.9 (sprawdzone, `docs/sources.md` §2); wagi i punkty: ZAŁOŻENIE |
| pewność | Σ wᵢ dla atrybutów declared/tested / Σ wᵢ; ≥ 0,6 wysoka, ≥ 0,3 średnia | ZAŁOŻENIE |
| K | max punktów funkcji urządzenia | ZAŁOŻENIE |
| R | (10 − Z) · (0,4 + 0,06 · K) | ZAŁOŻENIE, do kalibracji |
| E | 1 (chmura), 0,55 (VPN), 0,35 (brak dostępu zdalnego), 0,35 (Zigbee) | ZAŁOŻENIE, do kalibracji |

Archetyp `cloud: only` ma zawsze E = 1 (funkcje wymagają chmury). Zasoby Rdzenia (NAS, komputery, telefony)
nie są oceniane ani przenoszone – są celem ochrony.

## 3. Przepływy i wyjątki

Wymagane przepływy wynikają z archetypu i konfiguracji egzemplarza (`engine/flows.py`):
chmura producenta, aktualizacje (gdy wartość efektywna `upd` = auto), ruch z Rdzenia (VPN, casting/mDNS,
sterowanie lokalne), zapis/odtwarzanie z NAS, radio Zigbee.

Polityka stref (domyślnie „deny”; przypisanie przepływów do stref: ZAŁOŻENIE; wzorzec: RFC 8520 §1.7, §4.5–4.8, §8;
NIST SP 1800-15B §4.1.1–4.1.2 – szczegóły w `docs/sources.md` §4):

| Strefa | chmura | aktualizacje | ruch z Rdzenia |
|---|---|---|---|
| S1 · zaufane (Z ≥ próg) | tak | tak | tak |
| S2 · lokalne | wyjątek | tak | tak |
| S3 · kwarantanna | tak | tak | wyjątek |

Przepływ do NAS (IoT → Rdzeń) jest zawsze wyjątkiem. Radio Zigbee nigdy nie jest wyjątkiem.
Urządzenia Zigbee nie mają adresu IP i dziedziczą strefę (pierwszego) huba (bramka jako jedyne przejście
między warstwą urządzeń a siecią – ITU-T Y.2060 §8.4; konfiguracja bramkowa ZigBee ↔ IP – IoT-A ARM §7.6.3.1; bramki dla urządzeń bez IP na poziomie Connectivity – IoTWF 2014, s. 4).

Strefa S3 realizuje zalecenie EN 303 645 V3.1.3 5.3-15A: urządzenie bez aktualizacji powinno dać się odizolować.

## 4. Osiągalność i wpływ na system (I)

Graf osiągalności (`engine/graph.py`) dla atakującego, który przejął urządzenie IoT:

- **segment** – strefa (VLAN); router nie filtruje ruchu wewnątrz strefy, więc urządzenia strefy osiągają się nawzajem;
- **link** – Zigbee ↔ hub;
- **ujście** – zasób Rdzenia: osiągalny przez wyjątek do NAS (lub w płaskiej sieci), ale dalej nie propaguje.

Osiągalność = domknięcie przechodnie. Wyjątek do NAS jednego urządzenia daje więc drogę do Rdzenia
także jego sąsiadom w strefie (przez przejęcie urządzenia z wyjątkiem).

- I = min(3; ΣK osiągalnych / 40 + 1 · [osiągalny Rdzeń]) – współczynniki 3, 40, 1: ZAŁOŻENIE
- R_efekt = R · E · (1 + I)
- J = Σ R_efekt + λ · liczba wyjątków przepływów

Punkt odniesienia: **płaska sieć** – wszystkie urządzenia IP (z Rdzeniem) w jednym segmencie, bez wyjątków.

## 5. Przydział stref

- Kandydaci: strefy dostępne przy danej liczbie sieci IoT; S1 tylko przy Z ≥ próg (6, ZAŁOŻENIE).
- Przeszukiwanie lokalne (przeniesienia pojedyncze, przeniesienia i zamiany całych grup między strefami)
  z wieloma startami: wszystko w S3, każda inna strefa, pierwszy kandydat, 4 starty losowe z LCG (ziarno 7).
- Gdy liczba kombinacji ≤ `exact_search_limit` (50 000), silnik sprawdza wszystkie kombinacje i bierze optimum.
- Weryfikacja (`--verify`): pełne przeszukanie do `verify_limit` (300 000) i porównanie z wynikiem.
- Wrażliwość (`--sensitivity`): czy strefa urządzenia zmienia się przy Z ± 1.

Silnik jest deterministyczny: wynik zależy tylko od wejścia.

## 6. Różnice względem prototypu

Każdą poprawkę można wyłączyć (`model.options` w rubryce); `ModelOptions.prototype()` / `--prototype-compat`
wyłącza wszystkie – w tym trybie dom7 i warianty dają wyniki identyczne z prototypem (test regresji).

| # | Poprawka | Prototyp | Silnik | Wpływ na dom7 |
|---|---|---|---|---|
| P1 | `unknown_in_flows` | przepływ aktualizacji z wartości deklarowanej, choć punktacja traktuje `unknown` jako najgorszą | wartość efektywna (najgorsza) także przy przepływach | brak (żaden archetyp nie ma `upd: unknown`) |
| P2 | `hub_gate_includes_zigbee` | hub w S1, gdy Z huba ≥ próg; słabe urządzenie Zigbee mogło dziedziczyć S1 | wymagane Z ≥ próg dla huba i wszystkich jego urządzeń Zigbee | brak (Z urządzeń Zigbee = 7,05) |
| P3 | walidacja | nieznana funkcja → K = 0; brak trybu chmury → jak chmura; błędne pomieszczenie → Salon | błąd walidacji z opisem; Zigbee bez huba oraz zapis na NAS bez NAS w Rdzeniu → ostrzeżenie | brak |
| P4 | graf osiągalności | w płaskiej sieci urządzenie Zigbee bez huba „osiąga” wszystkich | Zigbee bez huba jest izolowane także w płaskiej sieci (I = 0) | brak (dom7 ma hub) |
| P5 | `exact_search_limit` | tylko heurystyka | pełne przeszukanie przy ≤ 50 000 kombinacji | **λ = 0, 3 sieci:** prototyp J = 76,03 (zamek S1, kamera w gabinecie S3), optimum J = 75,96 (zamek S3, kamera S1). Heurystyka nie znajduje go, bo wymaga to jednoczesnej zamiany dwóch urządzeń. Pozostałe 11 przypadków referencyjnych bez zmian. |

Rozważane i **pozostawione bez zmian** (celowe założenia, nie błędy):

- pesymistyczna osiągalność wewnątrz strefy (brak izolacji klientów Wi‑Fi, brak filtrowania L2);
- przepływ do NAS zawsze jako wyjątek (polityka Rdzenia nie dopuszcza ruchu IoT → Rdzeń);
- jedna, wspólna allowlista chmur producentów w szkicu nftables.

## 7. Ograniczenia

- Wartości archetypów to hipotezy o klasach urządzeń; większość ma proweniencję `assumed`.
- Model nie liczy łańcuchów exploitów, eksfiltracji danych ani ataków radiowych na Zigbee.
- Wyjątek do NAS daje zasięg tylko do NAS, bez dalszej propagacji w Rdzeniu.
- Reguły nftables są szkicem do przeglądu, nie były testowane na routerze.
- Poziomy skal kryteriów są interpretacją provisions EN 303 645 V3.1.3 – norma nie definiuje skali 0–10.

## 8. Test regresji

`tests/fixtures/prototype_dom7.json` – wyniki prototypu dla dom7 (1–3 sieci IoT × λ ∈ {0, 1, 2}) i trzech
pokazów, wygenerowane skryptem `node tools/extract_prototype_reference.mjs` bezpośrednio z
`prototype/prototyp-segmentacja-iot.html`. Test porównuje Z, K, E, R, I, R_efekt, strefy, przepływy,
wyjątki, KPI, wrażliwość oraz tekst CSV, Markdown i nftables.
