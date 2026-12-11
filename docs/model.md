# Model oceny i segmentacji – opis silnika

Dokument opisuje model zaimplementowany w `engine/`. Każda zmiana reguły, progu lub wagi wymaga aktualizacji
tego pliku i testów (zob. CLAUDE.md).

Wartości liczbowe są danymi, nie kodem: `data/rubric.yaml` (kryteria, skale, wagi, progi, polityka stref)
i `data/archetypes.yaml` (archetypy urządzeń). Każda z nich ma pole `source`; wartości bez źródła zewnętrznego
są oznaczone jako **ZAŁOŻENIE**. Źródła i stan ich weryfikacji: `docs/sources.md`.

> Poprzednia wersja modelu (optymalizacja funkcji celu J = Σ R·E·(1+I) + λ·wyjątki, solver, analiza wrażliwości)
> jest w tagu git `v1-pelny-model`. Zastąpiły ją reguły decyzyjne, bo każdy przydział da się wyjaśnić jednym zdaniem.

## 1. Wejście

- **Rubryka** – 6 kryteriów oceny Z (waga, skala 0–10), punkty funkcji (K), progi, polityka stref, strefy dostępne
  przy 1–3 sieciach IoT.
- **Archetypy** – klasy urządzeń (nie produkty): łączność (wifi/eth/zigbee), tryb chmury (only/hybrid), funkcje,
  flagi (Rdzeń, hub, tryb lokalny, NAS, ruch z Rdzenia), atrybuty z proweniencją.
- **Scenariusz** – pomieszczenia, urządzenia (archetyp, pomieszczenie, dostęp zdalny relay/vpn/none, tryb lokalny, NAS,
  nadpisania atrybutów egzemplarza) i liczba sieci IoT na routerze. Warianty: `extends`, `modify_devices`,
  `add_devices`, `remove_devices`.

Proweniencja atrybutu: `declared` (dokumentacja producenta), `tested` (pomiar egzemplarza – nadpisanie w scenariuszu),
`assumed` (literatura, hipoteza), `unknown` → **najgorsza wartość skali**.

## 2. Ocena urządzenia

| Symbol | Wzór | Źródło |
|---|---|---|
| Z | Σ wᵢ·pᵢ / Σ wᵢ, pᵢ – punkty wartości efektywnej kryterium | kryteria: EN 303 645 V3.1.3 §5.1, §5.2, §5.3, §5.5/§5.8, §5.6, §5.9; wagi i punkty: ZAŁOŻENIE |
| K | max punktów funkcji urządzenia | ZAŁOŻENIE |
| słabe urządzenie | urządzenie IoT z Z < `s1_gate` (6) | ZAŁOŻENIE |
| cenny cel | urządzenie IoT z K ≥ `target_threshold` (7): obraz, mikrofon, zamek, hub | ZAŁOŻENIE |

Zasoby Rdzenia (NAS, komputery, telefony) nie są oceniane ani przenoszone – są celem ochrony.

## 3. Reguły przydziału

Pierwsza pasująca reguła wygrywa (`engine/rules.py`). Kolejność wynika z zasady najmniejszych uprawnień:
najpierw pytamy, czy urządzenie w ogóle potrzebuje internetu, dopiero potem patrzymy na ocenę Z.

| # | Warunek | Strefa |
|---|---|---|
| R0 | zasób domowników (`core`) | C · Rdzeń |
| R1 | urządzenie Zigbee | strefa huba (brak adresu IP, ruch tylko przez hub) |
| R2 | nie potrzebuje chmury: `cloud: hybrid` i dostęp zdalny `vpn` albo `none` | S2 · lokalne |
| R3 | potrzebuje chmury (`cloud: only` albo dostęp przez chmurę) i Z ≥ próg | S1 · zaufane |
| R4 | potrzebuje chmury i Z < próg | S3 · kwarantanna |

- **Najsłabsze ogniwo.** Z huba w R3/R4 = min(Z huba, Z jego urządzeń Zigbee). Słaby czujnik przenosi do S3 hub
  razem z całą siecią Zigbee. To jest zależność oceny od całego systemu, a nie tylko od jednego urządzenia.
  Urządzenia Zigbee dziedziczą strefę pierwszego huba; Zigbee bez huba jest izolowane (strefa X).
- **Mniej sieci IoT.** Gdy strefy z reguły nie ma przy danej liczbie sieci (`networks` w rubryce), urządzenie
  z Z ≥ próg trafia do S1, a pozostałe do S3. Przy 1 sieci wszystko trafia do S3.
- **Blisko progu.** Gdy o strefie zdecydowało Z i |Z − próg| < `near_gate_margin` (0,5, ZAŁOŻENIE), raport zaznacza,
  że pomiar egzemplarza może zmienić strefę.

Strefa S3 realizuje zalecenie EN 303 645 V3.1.3 5.3-15A: urządzenie bez aktualizacji powinno dać się odizolować.

## 4. Przepływy i wyjątki

Wymagane przepływy wynikają z archetypu i konfiguracji egzemplarza (`engine/flows.py`): chmura producenta,
aktualizacje (gdy wartość efektywna `upd` = auto), ruch z Rdzenia (VPN, casting/mDNS, sterowanie lokalne),
zapis/odtwarzanie z NAS, radio Zigbee.

Polityka stref (domyślnie „deny”; przypisanie przepływów do stref: ZAŁOŻENIE; wzorzec: RFC 8520 §1.7, §4.5–4.8, §8;
NIST SP 1800-15B §4.1.1–4.1.2 – szczegóły w `docs/sources.md` §4):

| Strefa | chmura | aktualizacje | ruch z Rdzenia |
|---|---|---|---|
| S1 · zaufane | tak | tak | tak |
| S2 · lokalne | wyjątek | tak | tak |
| S3 · kwarantanna | tak | tak | wyjątek |

Przepływ do NAS (IoT → Rdzeń) jest zawsze wyjątkiem. Radio Zigbee nigdy nie jest wyjątkiem (bramka jako jedyne
przejście między warstwą urządzeń a siecią – ITU-T Y.2060 §8.4; IoT-A ARM §7.6.3.1; IoTWF 2014, s. 4).
Reguła R2 nie tworzy wyjątku „chmura w S2”, bo do S2 trafiają tylko urządzenia, które chmury nie potrzebują.

## 5. Ścieżki ataku – miara efektu segmentacji

Atakujący przejmuje **słabe** urządzenie IoT (prawdopodobny punkt wejścia – ZAŁOŻENIE). Z niego osiąga:

- urządzenia w tej samej strefie (router nie filtruje ruchu wewnątrz VLAN-u; urządzenia Zigbee należą do strefy huba);
- Rdzeń, jeśli ktokolwiek w strefie ma wyjątek do NAS (przejęcie sąsiada z wyjątkiem);
- w **płaskiej sieci** (punkt odniesienia) – wszystkie urządzenia IoT i Rdzeń.

Raport porównuje płaską sieć z segmentacją w dwóch liczbach:

- **ścieżki do cennych celów** – liczba par (słabe urządzenie, cenny cel) w tej samej grupie;
- **droga do Rdzenia** – liczba słabych urządzeń, które osiągają Rdzeń.

Segmentacja nigdy nie dodaje ścieżek (test `test_segmentation_never_adds_paths`). Dla wyjątku do NAS, który otwiera
słabym urządzeniom drogę do Rdzenia, raport podaje rekomendację: reguły przydziału tego nie zmienią, pomaga tylko
rezygnacja z NAS dla tego urządzenia.

## 6. Ograniczenia

- Wartości archetypów to hipotezy o klasach urządzeń; większość ma proweniencję `assumed`.
- Progi (`s1_gate`, `target_threshold`, `near_gate_margin`), wagi i punkty skal to ZAŁOŻENIE – nie były kalibrowane.
- Atakujący startuje tylko ze słabego urządzenia; przejęcie urządzenia z Z ≥ progu nie jest modelowane.
- Model nie liczy łańcuchów exploitów, eksfiltracji danych ani ataków radiowych na Zigbee.
- Wyjątek do NAS daje zasięg tylko do Rdzenia jako całości, bez modelowania jego wnętrza.
- Reguły nftables są szkicem do przeglądu, nie były testowane na routerze.
- Poziomy skal kryteriów są interpretacją provisions EN 303 645 V3.1.3 – norma nie definiuje skali 0–10.

## 7. Scenariusze

Trzy scenariusze wbudowane; każdy pokazuje jeden problem, który pilnuje `tests/test_scenarios.py`.
Urządzenia to archetypy; `overrides` w mieszkanie_zigbee to hipotetyczny pomiar.

| Scenariusz | Urządzenia (IoT) | Sieci | Problem | Wynik |
|---|---|---|---|---|
| `dom_rodzinny.yaml` | 20 (17), 7 pomieszczeń | 3 | **referencyjny**: NAS jako droga do Rdzenia; ta sama klasa kamer przez VPN (S2) i przez chmurę (S1) | ścieżki 40 → 10; droga do Rdzenia 6 → 6, bo TV w S3 ma wyjątek do NAS – po wyłączeniu NAS dla TV: 0 |
| `kawalerka.yaml` | 9 (7) | 1 | router z jedną siecią IoT: wszystko w S3, zamek dzieli strefę z tanią kamerą | ścieżki 18 → 18, droga do Rdzenia 5 → 0 – sama separacja Rdzenia |
| `mieszkanie_zigbee.yaml` | 16 (14) | 2 | najsłabsze ogniwo: czujnik z Z = 5,5 przenosi hub (Z = 8,5) i 10 urządzeń Zigbee do S3 | ścieżki 10 → 7, droga do Rdzenia 3 → 0 |

Analiza każdego scenariusza trwa kilka milisekund (bez przeszukiwania – reguły są liniowe względem liczby urządzeń).
