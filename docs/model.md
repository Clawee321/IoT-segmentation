# Model oceny i segmentacji – opis silnika

Dokument opisuje model zaimplementowany w `engine/`. Każda zmiana reguły, progu lub wagi wymaga aktualizacji
tego pliku i testów (zob. CLAUDE.md).

Wartości liczbowe są danymi, nie kodem: `data/rubric.yaml` (kryteria, skale, wagi, progi, polityka stref)
i `data/archetypes.yaml` (archetypy urządzeń). Każda z nich ma pole `source`; wartości bez źródła zewnętrznego
są oznaczone jako **ZAŁOŻENIE**. Źródła i stan ich weryfikacji: `docs/sources.md`.

> Poprzednia wersja modelu (optymalizacja funkcji celu J = Σ R·E·(1+I) + λ·wyjątki, solver, analiza wrażliwości)
> jest w tagu git `v1-pelny-model`. Zastąpiły ją reguły decyzyjne, bo każdy przydział da się wyjaśnić jednym zdaniem.

## 1. Wejście

- **Rubryka** – 6 kryteriów oceny Z (waga, skala 0–10), punkty funkcji (K) z kategorią danych, którą funkcja
  wytwarza, kategorie danych (wrażliwe lub nie), progi, polityka stref, strefy dostępne przy 1–3 sieciach IoT.
- **Archetypy** – klasy urządzeń (nie produkty): łączność (wifi/eth/zigbee), tryb chmury (only/hybrid), funkcje,
  flagi (Rdzeń, hub, tryb lokalny, NAS, ruch z Rdzenia), atrybuty z proweniencją.
- **Scenariusz** – pomieszczenia, urządzenia (archetyp, pomieszczenie, dostęp zdalny relay/vpn/none, tryb lokalny, NAS,
  nadpisania atrybutów egzemplarza) i liczba sieci IoT na routerze. Warianty: `extends`, `modify_devices`,
  `add_devices`, `remove_devices`.

Proweniencja atrybutu: `declared` (dokumentacja producenta), `tested` (pomiar egzemplarza – nadpisanie w scenariuszu),
`assumed` (literatura, hipoteza), `unknown` → **najgorsza wartość skali**.

## 2. Ocena i klasyfikacja urządzenia

Algorytm ma trzy etapy: **klasyfikacja** urządzeń (ten rozdział), **przydział** stref regułami R0–R7 (§4)
i **decyzje przepływów** regułami F1–F7 (§5). Wejściem obu etapów reguł są przepływy danych (§3).

| Symbol | Wzór | Źródło |
|---|---|---|
| Z | Σ wᵢ·pᵢ / Σ wᵢ, pᵢ – punkty wartości efektywnej kryterium | kryteria: EN 303 645 V3.1.3 §5.1, §5.2, §5.3, §5.5/§5.8, §5.6, §5.9; wagi i punkty: ZAŁOŻENIE |
| K | max punktów funkcji urządzenia | ZAŁOŻENIE |
| blokada | wartość efektywna kryterium na poziomie z `violates` – niespełnione provision obowiązkowe (M) | provisions: EN 303 645 V3.1.3 (status M w `source` kryteriów); reguła: ZAŁOŻENIE |
| słabe urządzenie | urządzenie IoT z Z < `s1_gate` (6) **albo** z blokadą | ZAŁOŻENIE |
| cenny cel | urządzenie IoT z K ≥ `target_threshold` (7): obraz, mikrofon, zamek, hub | ZAŁOŻENIE |

Poziomy blokujące (`violates` w rubryce): hasła uniwersalne (5.1-1), brak aktualizacji (5.3-2), brak polityki
zgłaszania podatności (5.2-1), brak szyfrowania (5.5-1). Blokada wynika z wartości efektywnej, więc atrybut `unknown`
(najgorszy poziom) też blokuje. Uzasadnienie: Z jest średnią ważoną, a średnia może ukryć niespełnione wymaganie
obowiązkowe (np. urządzenie z Z = 7, ale z hasłem wspólnym dla wszystkich egzemplarzy).

Zasoby Rdzenia (NAS, komputery, telefony) nie są oceniane ani przenoszone – są celem ochrony.

## 3. Przepływy danych urządzenia

Analiza zaczyna się od przepływów (`engine/flows.py`) – dokąd urządzenie musi wysyłać dane, żeby działać.
Wymagane przepływy wynikają z archetypu i konfiguracji egzemplarza:

| Typ | Kiedy powstaje | Kierunek |
|---|---|---|
| `cloud` | `cloud: only` albo `cloud: hybrid` z dostępem zdalnym `relay` | strefa → internet (chmura producenta) |
| `upd` | wartość efektywna `upd` = auto (`unknown` → brak aktualizacji) | strefa → internet (serwery aktualizacji) |
| `cli` | VPN domowy, casting/mDNS, sterowanie lokalne | Rdzeń → strefa |
| `nas` | archetyp obsługuje NAS i egzemplarz ma `nas: true` | strefa → NAS w Rdzeniu |
| `radio` | urządzenie Zigbee | do huba, poza siecią IP |

**Kategorie danych.** Każda funkcja w rubryce wytwarza kategorię danych (`capabilities.*.data`): obraz, dźwięk,
obecność domowników, zdarzenia dostępu (wrażliwe) oraz multimedia i polecenia/stan (niewrażliwe). Przepływy `cloud`,
`cli` i `radio` niosą dane urządzenia, a hub także dane swoich urządzeń Zigbee. Przepływ `nas` niesie obraz (kamery)
albo multimedia, `upd` nie niesie danych domowników. Wrażliwość obrazu: EN 303 645 V3.1.3 5.8-2 (NOTE);
pozostałe kategorie: ZAŁOŻENIE.

**Profil przepływów** to skrót do raportu: I – przepływ do chmury, L – ruch z Rdzenia, N – przepływ do NAS
(np. „I·L·N”, „–”). Profil decyduje o R5/R6; kategorie danych nie zmieniają przydziału stref, tylko status
przepływu do chmury (F5).

## 4. Reguły przydziału

Pierwsza pasująca reguła wygrywa (`engine/rules.py`). Kolejność:

1. **Tożsamość urządzenia** (R0–R2) – Rdzeń i Zigbee nie są przydzielane samodzielnie.
2. **Izolacja słabych** (R3–R4) – słabe urządzenie zawsze trafia do kwarantanny, niezależnie od potrzeb przepływów
   (EN 303 645 V3.1.3 5.3-15A: urządzenie bez aktualizacji powinno dać się odizolować).
3. **Najmniejsze uprawnienia** (R5–R6) – urządzenie godne zaufania dostaje internet tylko wtedy, gdy ma przepływ
   do chmury producenta.
4. **Ograniczenia routera** (R7) – gdy strefy z R5/R6 nie ma, najbliższa dostępna.

| # | Warunek | Strefa |
|---|---|---|
| R0 | zasób domowników (`core`) | C · Rdzeń |
| R1 | urządzenie Zigbee, w domu jest hub | strefa huba (brak adresu IP, ruch tylko przez hub) |
| R2 | urządzenie Zigbee bez huba | X · izolowane radiowo |
| R3 | blokada (hub: także blokada urządzenia z jego sieci Zigbee) | S3 · kwarantanna |
| R4 | Z < próg (hub: najsłabsze ogniwo) | S3 · kwarantanna |
| R5 | brak przepływu `cloud` (np. `cloud: hybrid` z dostępem `vpn` albo `none`) | S2 · lokalne |
| R6 | przepływ `cloud` | S1 · zaufane |
| R7 | strefy z R5/R6 nie ma przy danej liczbie sieci (`networks`) | najbliższa dostępna: S2 → S1 → S3, S1 → S3 |

- **Niezmiennik.** Słabe urządzenie IP jest zawsze w S3 (S3 jest dostępna przy każdej liczbie sieci – walidacja
  rubryki). Ścieżki ataku po segmentacji powstają więc tylko w S3 i w strefach scalonych przez R7.
- **Najsłabsze ogniwo.** Hub dziedziczy blokady swoich urządzeń Zigbee (R3), a jego Z w R4–R6 = min(Z huba, Z jego
  urządzeń Zigbee). Słaby albo zablokowany czujnik przenosi do S3 hub razem z całą siecią Zigbee – zależność oceny
  od całego systemu. Sam hub nie staje się przez to słaby (nie jest punktem wejścia w ścieżkach ataku).
- **R7.** Kolejność stref zapasowych: S2 → S1 (urządzenie dostaje internet, którego nie potrzebuje, ale nie trafia
  do słabych) → S3. Gdy R7 umieszcza cenny cel w strefie ze słabymi urządzeniami, raport rekomenduje dodatkową
  sieć IoT.
- **Blisko progu.** Gdy o strefie zdecydowało Z (R4–R7) i |Z − próg| < `near_gate_margin` (0,5, ZAŁOŻENIE), raport
  zaznacza, że pomiar egzemplarza może zmienić strefę.

## 5. Reguły przepływów

Po przydziale stref każdy wymagany przepływ dostaje status w strefie swojego urządzenia.

Polityka stref (domyślnie „deny”; przypisanie przepływów do stref: ZAŁOŻENIE; wzorzec: RFC 8520 §1.7, §4.5–4.8, §8;
NIST SP 1800-15B §4.1.1–4.1.2 – szczegóły w `docs/sources.md` §4):

| Strefa | chmura | aktualizacje | ruch z Rdzenia |
|---|---|---|---|
| S1 · zaufane | tak | tak | tak |
| S2 · lokalne | wyjątek | tak | tak |
| S3 · kwarantanna | tak | tak | wyjątek |

Przepływ do NAS (IoT → Rdzeń) nigdy nie mieści się w polityce. Reguły przepływów (pierwsza pasująca;
kolejność: ochrona Rdzenia, prywatność danych opuszczających dom, polityka strefy, wyjątki):

| # | Warunek | Status |
|---|---|---|
| F1 | radio Zigbee | radio – tylko do huba, poza siecią IP |
| F2 | do Rdzenia (NAS); urządzenie słabe | **odrzucony** – utrata funkcji |
| F3 | do Rdzenia; w strefie są słabe urządzenia | **odrzucony** – utrata funkcji |
| F4 | do Rdzenia; pozostałe | wyjątek – tylko z adresu urządzenia do NAS |
| F5 | do chmury z danymi wrażliwymi; poziom „enc” słabszy niż najlepszy w skali | **warunkowy** – dozwolony z ostrzeżeniem |
| F6 | przepływ mieści się w polityce strefy | dozwolony |
| F7 | pozostałe poza polityką (ruch z Rdzenia do S3; chmura w strefie bez internetu) | wyjątek tylko dla tego urządzenia |

- **Radio** nie jest wyjątkiem: bramka jest jedynym przejściem między warstwą urządzeń a siecią (ITU-T Y.2060 §8.4;
  IoT-A ARM §7.6.3.1; IoTWF 2014, s. 4).
- **F2–F4.** Wyjątek do NAS otwiera drogę do Rdzenia każdemu, kto przejmie urządzenie z tej strefy (§6). Framework
  przyznaje go tylko urządzeniu, które samo nie jest słabe (F2) i nie dzieli strefy ze słabymi (F3) – pozostałe
  przepływy do Rdzenia odrzuca i raportuje jako utratę funkcji. Po segmentacji żadne słabe urządzenie nie ma drogi
  do Rdzenia (test `test_no_core_reach_after_segmentation`); ceną jest liczba odrzuconych przepływów. Uzasadnienie:
  polityka nie może mieć funkcji, która ją obchodzi (IoT-A ARM §7.5.2, `docs/sources.md`).
- **F5.** Przepływ do chmury z danymi wrażliwymi (§3) przy słabszym niż najlepszy poziomie kryterium „enc”.
  Segmentacja go nie blokuje (urządzenie bez niego nie działa) – chroni go tylko szyfrowanie (EN 303 645 V3.1.3
  §5.5, §5.8). Status „warunkowy” = dozwolony, ale z ostrzeżeniem prywatności i rekomendacją (dostęp lokalny/VPN
  albo model z uwierzytelnionym szyfrowaniem).
- **F7.** Ruch z Rdzenia do urządzenia (np. casting do TV w S3) to wyjątek ograniczony do adresu urządzenia.
  Kierunek Rdzeń → IoT nie daje atakującemu w strefie drogi do Rdzenia (połączenie inicjuje Rdzeń).
  Chmura w S2 nie występuje, bo R5 kieruje do S2 tylko urządzenia bez przepływu `cloud`.
- **Rekomendacje.** Raport podaje, co zrobić z blokadami (R3), najsłabszym ogniwem huba, każdym odrzuconym
  przepływem (spełnić wymagania obowiązkowe albo podnieść ocenę pomiarem; przenieść słabych sąsiadów; zrezygnować
  z funkcji), przepływami warunkowymi (F5) i cennymi celami umieszczonymi przez R7 obok słabych urządzeń.

### Dane wrażliwe wychodzące z domu

Raport wymienia każdy przepływ `cloud` z danymi wrażliwymi razem z efektywnym poziomem „enc”; przepływy ze słabym
kanałem mają status F5. Dane w przepływach `cli` i `nas` nie opuszczają domu.

## 6. Ścieżki ataku – miara efektu segmentacji

Atakujący przejmuje **słabe** urządzenie IoT (Z < próg albo blokada; prawdopodobny punkt wejścia – ZAŁOŻENIE).
Z niego osiąga:

- urządzenia w tej samej strefie (router nie filtruje ruchu wewnątrz VLAN-u; urządzenia Zigbee należą do strefy huba);
- Rdzeń, jeśli ktokolwiek w strefie ma przyznany wyjątek do NAS (przejęcie sąsiada z wyjątkiem) – reguły F2–F4
  wykluczają to po segmentacji;
- w **płaskiej sieci** (punkt odniesienia) – wszystkie urządzenia IoT i Rdzeń.

Raport porównuje płaską sieć z segmentacją w dwóch liczbach:

- **ścieżki do cennych celów** – liczba par (słabe urządzenie, cenny cel) w tej samej grupie;
- **droga do Rdzenia** – liczba słabych urządzeń, które osiągają Rdzeń.

Segmentacja nigdy nie dodaje ścieżek (test `test_segmentation_never_adds_paths`). Trzecia liczba raportu to
**przepływy odrzucone** – koszt segmentacji w funkcjach urządzeń.

## 7. Ograniczenia

- Wartości archetypów to hipotezy o klasach urządzeń; większość ma proweniencję `assumed`.
- Progi (`s1_gate`, `target_threshold`, `near_gate_margin`), wagi i punkty skal to ZAŁOŻENIE – nie były kalibrowane.
- Atakujący startuje tylko ze słabego urządzenia; przejęcie urządzenia z Z ≥ progu i bez blokady nie jest modelowane.
- Blokada (R3) uwzględnia tylko provisions obowiązkowe ujęte w 6 kryteriach; inne provisions (M) EN 303 645 nie są oceniane.
- R7 może dać urządzeniu bez przepływu do chmury strefę z internetem (S1) – świadomy kompromis przy 2 sieciach IoT.
- Model nie liczy łańcuchów exploitów, eksfiltracji danych ani ataków radiowych na Zigbee.
- Wyjątek do NAS daje zasięg tylko do Rdzenia jako całości, bez modelowania jego wnętrza.
- Kategorie danych wynikają z funkcji archetypu, nie z analizy ruchu; wrażliwość kategorii poza obrazem to ZAŁOŻENIE.
- Kanał do chmury oceniany jest jednym kryterium „enc” dla całego urządzenia.
- Reguły nftables są szkicem do przeglądu, nie były testowane na routerze.
- Poziomy skal kryteriów są interpretacją provisions EN 303 645 V3.1.3 – norma nie definiuje skali 0–10.

## 8. Scenariusze

Trzy scenariusze wbudowane; każdy pokazuje jeden problem, który pilnuje `tests/test_scenarios.py`.
Urządzenia to archetypy; `overrides` w mieszkanie_zigbee to hipotetyczny pomiar.

| Scenariusz | Urządzenia (IoT) | Sieci | Problem | Wynik |
|---|---|---|---|---|
| `dom_rodzinny.yaml` | 20 (17), 7 pomieszczeń | 3 | **referencyjny**: NAS jako droga do Rdzenia; ta sama klasa kamer przez VPN (S2) i przez chmurę (S1) | ścieżki 40 → 10; droga do Rdzenia 6 → 0; kamery dostają NAS (F4), słaba TV w S3 traci odtwarzanie z NAS (F2); niania i 3 żarówki z blokadą (R3); niania wysyła obraz i dźwięk bez szyfrowania (F5) |
| `kawalerka.yaml` | 9 (7) | 1 | router z jedną siecią IoT: wszystko w S3, zamek dzieli strefę z tanią kamerą | ścieżki 18 → 18, droga do Rdzenia 5 → 0 – sama separacja Rdzenia; zamek i głośnik w S3 przez R7 – rekomendacja dodatkowej sieci IoT |
| `mieszkanie_zigbee.yaml` | 16 (14) | 2 | najsłabsze ogniwo: zmierzony czujnik bez aktualizacji (5.3-2, `tested`) przenosi hub (Z = 8,5) i 10 urządzeń Zigbee do S3 (R3) | ścieżki 10 → 7, droga do Rdzenia 3 → 0; hub wysyła do chmury obecność domowników (zdarzenia czujników) |

Analiza każdego scenariusza trwa kilka milisekund (bez przeszukiwania – reguły są liniowe względem liczby urządzeń).
