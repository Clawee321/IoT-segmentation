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
- Wrażliwość na współczynniki modelu (`--sweep`): §9.

Silnik jest deterministyczny: wynik zależy tylko od wejścia.

## 6. Różnice względem prototypu

Każdą poprawkę można wyłączyć (`model.options` w rubryce); `ModelOptions.prototype()` / `--prototype-compat`
wyłącza wszystkie (logika modelu jak w prototypie; automatyczne porównanie z prototypem usunięto – §8).

| # | Poprawka | Prototyp | Silnik | Wpływ na scenariusze (§10) |
|---|---|---|---|---|
| P1 | `unknown_in_flows` | przepływ aktualizacji z wartości deklarowanej, choć punktacja traktuje `unknown` jako najgorszą | wartość efektywna (najgorsza) także przy przepływach | brak (żaden archetyp nie ma `upd: unknown`) |
| P2 | `hub_gate_includes_zigbee` | hub w S1, gdy Z huba ≥ próg; słabe urządzenie Zigbee mogło dziedziczyć S1 | wymagane Z ≥ próg dla huba i wszystkich jego urządzeń Zigbee | **mieszkanie_zigbee:** czujnik starszej generacji (Z = 5,5) blokuje hub w S1 – hub z 10 urządzeniami Zigbee trafia do S3, J = 55,30 zamiast 38,60 w prototypie (tam słaby czujnik dziedziczy S1). Pozostałe scenariusze: brak (Z urządzeń Zigbee = 7,05) |
| P3 | walidacja | nieznana funkcja → K = 0; brak trybu chmury → jak chmura; błędne pomieszczenie → Salon | błąd walidacji z opisem; Zigbee bez huba oraz zapis na NAS bez NAS w Rdzeniu → ostrzeżenie | brak |
| P4 | graf osiągalności | w płaskiej sieci urządzenie Zigbee bez huba „osiąga” wszystkich | Zigbee bez huba jest izolowane także w płaskiej sieci (I = 0) | brak (każdy scenariusz z Zigbee ma hub) |
| P5 | `exact_search_limit` | tylko heurystyka | pełne przeszukanie przy ≤ 50 000 kombinacji | przy ustawieniach scenariuszy brak. **dom_audyt, λ = 0:** heurystyka prototypu J = 58,01, optimum J = 57,45 – różnica w strefach 6 urządzeń (m.in. zamek S3 → S1, Smart TV zmierzony S3 → S2); heurystyka nie znajduje optimum, bo wymaga ono jednoczesnej zmiany kilku stref (test `test_p5_exact_search_beats_heuristic_local_minimum`) |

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

## 8. Zgodność z prototypem

Test regresji z prototypem (scenariusz dom7, wyniki referencyjne `tests/fixtures/prototype_dom7.json` generowane
z `prototype/prototyp-segmentacja-iot.html`) został usunięty 2026-12-11 razem ze scenariuszem dom7 – scenariusze
zastąpiono pięcioma nowymi (§10). Tryb `--prototype-compat` (`ModelOptions.prototype()`) nadal wyłącza poprawki P1–P5,
ale nie jest już porównywany automatycznie z wynikami prototypu. Format liczb (`engine/fmt.py`) i eksportów pozostaje
przejęty z prototypu; test `tests/test_exports.py` sprawdza formatowanie liczb zgodne z JavaScriptem.

## 9. Wrażliwość i kalibracja (etap 2)

Moduł `engine/experiments.py`, w CLI opcja `--sweep`. Analiza „jeden parametr naraz” (OAT): zmieniamy jeden
współczynnik rubryki albo λ, resztę zostawiamy i ponownie wyznaczamy przydział. Wartości w `data/rubric.yaml`
**nie zostały zmienione** – etap 2 mierzy, które z nich decydują o wyniku; wszystkie pozostają ZAŁOŻENIEM.

```
python -m engine scenarios/dom_rodzinny.yaml --sweep list                    # rejestr 45 parametrów
python -m engine scenarios/dom_rodzinny.yaml --sweep s1_gate --values 4:9:0.5 # przemiatanie jednego parametru
python -m engine scenarios/dom_rodzinny.yaml --sweep all [-f csv|json] [-o plik] # podsumowanie wszystkich
python -m engine scenarios/dom_rodzinny.yaml --sweep impact_cap,lambda       # podsumowanie wybranych
```

- **Parametry**: `lambda`, `weight.<kryterium>`, `points.<kryterium>.<poziom>`, `capability.<funkcja>`, `s1_gate`,
  `risk_base`, `risk_k_slope`, `exposure.<tryb>`, `impact_k_divisor`, `impact_cap`, `impact_core_bonus`.
- **Przemiatanie** (`--sweep NAZWA`): domyślnie 0,25–2 × wartość bazowa (wagi i współczynniki), ±3 pkt (skala 0–10),
  λ = 0–4. Gdy przydział zmienia się między sąsiednimi wartościami, próg jest zawężany bisekcją do 0,01.
- **Podsumowanie** (`--sweep all`): zaburzenia ±10%, ±25%, ±50% albo ±0,5, ±1, ±2 pkt (λ: ±0,25, ±0,5, ±1);
  ranking parametrów od najmniejszego zaburzenia, które zmienia przydział.
- **Urządzenia zamienne**: urządzenia o tym samym archetypie i tej samej konfiguracji egzemplarza (dostęp zdalny,
  tryb lokalny, NAS, nadpisania) dają to samo J niezależnie od pomieszczenia. Zamiana ich stref to wybór między
  remisami, więc nie liczy się jako zmiana przydziału – liczy się zmiana liczby urządzeń klasy w strefach.

### 9.1. Oczekiwany kierunek optymalnego J

Dla ustalonego przydziału J jest monotoniczne w każdym z poniższych parametrów, a zbiór dopuszczalnych przydziałów
od nich nie zależy albo zmienia się w tę samą stronę – więc optymalne J też jest monotoniczne. Raport zgłasza
naruszenia (`Param.direction`); sprawdzane są tylko wyniki pełnego przeszukania.

| Parametr | J* przy wzroście | Uzasadnienie |
|---|---|---|
| `lambda` | nie maleje | J = Σ R_efekt + λ·wyjątki, liczba wyjątków ≥ 0 |
| `points.*` | nie rośnie | Z nie maleje (dla `unknown` najgorszy poziom też nie traci punktów), R nie rośnie, kandydaci S1 nie znikają |
| `capability.*` | nie maleje | K nie maleje → R urządzenia i I jego sąsiadów nie maleją |
| `s1_gate` | nie maleje | wyższy próg zawęża zbiór dopuszczalnych przydziałów |
| `risk_base`, `risk_k_slope`, `exposure.*` | nie maleje | R·E nie maleje (10 − Z ≥ 0) |
| `impact_cap`, `impact_core_bonus` | nie maleje | I nie maleje |
| `impact_k_divisor` | nie rośnie | I nie rośnie |
| `weight.*` | brak gwarancji | Z jest średnią ważoną – waga przesuwa Z w stronę punktów danego kryterium |

### 9.2. Wyniki dla scenariuszy (stan 2026-12-11)

Pełny raport scenariusza referencyjnego: `docs/wrazliwosc_dom_rodzinny.md`
(regeneracja: `python -m engine scenarios/dom_rodzinny.yaml --sweep all -o docs/wrazliwosc_dom_rodzinny.md`).

| Scenariusz | Metoda | Parametry zmieniające przydział | Zmiana już przy najmniejszym zaburzeniu |
|---|---|---|---|
| dom_rodzinny | pełne przeszukanie | 1 z 45: `s1_gate` (−1 pkt: Smart TV do S1, 11 stref; +2 pkt: hub z Zigbee do S2, 9 stref) | brak |
| kawalerka | pełne przeszukanie | 0 z 45 (jedna strefa IoT – przydział nie ma wyboru) | – |
| mieszkanie_zigbee | pełne przeszukanie | 2 z 45: `s1_gate` −0,5 i `weight.upd` −50% – oba podnoszą słaby czujnik ponad próg, hub z całą siecią Zigbee (11 urządzeń) przechodzi S3 → S1 | brak |
| dom_audyt | pełne przeszukanie | 9 z 45, m.in. `s1_gate` +0,5, `points.{cred.unique, upd.auto, enc.tls}` −2, `lambda` −1, `impact_cap` −50% | `s1_gate` +0,5: zmierzone egzemplarze tuż nad progiem (Z 6,35 i 6,45) tracą S1, zmiana 4 stref |
| dom_wielopokoleniowy | heurystyka | 9 z 45, m.in. `impact_cap`, `impact_k_divisor` (−25%: 31 stref), `s1_gate`, `lambda`, `capability.appliance` | `capability.appliance` −1, `capability.light` ±2, `lambda` ±1: głównie AGD (K = 4, Z = 5,45) i tanie kamery S2 ↔ S3 |

Naruszeń oczekiwanej monotoniczności: 0 (we wszystkich scenariuszach rozwiązywanych pełnym przeszukaniem).

### 9.3. Wnioski do kalibracji

- **W1. Oś Z decyduje o przydziale tylko przy progu S1.** W dom_rodzinny wagi ±50% i punkty skal ±2 pkt nie zmieniają
  żadnej strefy (zmieniają J o ≤ 8%). O przydziale decydują: wzór I (`impact_k_divisor`, `impact_cap`,
  `impact_core_bonus`), próg S1 i λ. Wyjątek to urządzenia blisko progu: w dom_audyt (Z 6,35 i 6,45) i w
  mieszkanie_zigbee (słaby czujnik, Z 5,5) wagi i punkty skal przenoszą je przez próg. Kalibrację warto zacząć od
  wzoru I, a wagi kryteriów można uzasadniać statusem M/R provisions (`docs/sources.md` §2).
- **W2. Próg S1 działa skokowo, a progi to Z urządzeń.** W dom_rodzinny przydział zmienia się dokładnie przy 5,35
  (Smart TV), 7,05 (urządzenia Zigbee – poprawka P2 blokuje hub), 8,0 (głośnik) i 9,0 (kamery z RTSP); każda wartość
  progu między 5,35 a 7,05 daje ten sam wynik. Urządzenie tuż nad progiem jest punktem kruchym: w dom_audyt zapas
  0,35 i 0,45 – próg 6,5 albo −2 pkt dla `tls`, `auto` lub `unique` przebudowuje 4 strefy.
- **W3. Bliskie remisy są tanie.** W dom_wielopokoleniowy najmniejsze zaburzenia przenoszą AGD (K = 4, Z = 5,45) i tanie
  kamery między S2 i S3; różnica J między tymi wariantami jest rzędu ułamka punktu. Taka zmiana nie oznacza
  niestabilności modelu, ale w raporcie warto ją pokazywać jako „strefa do wyboru”.
- **W4. Nasycenie I w dużych domach (do decyzji).** Współczynniki I (dzielnik 40, limit 3) pasują do domu
  z ok. 20 urządzeniami: w dom_rodzinny maks. I po segmentacji = 1,7. W dom_wielopokoleniowy (54 urządzenia IoT)
  limit osiąga 35 urządzeń – dołożenie kolejnego urządzenia do nasyconej strefy nic nie kosztuje jej członków, więc
  optimum tworzy jedną dużą strefę S1 (35 urządzeń) z kamerami zapisującymi na NAS, przez co **42 z 54** urządzeń ma
  po segmentacji drogę do Rdzenia. Przy `impact_k_divisor` = 60 nasycenie znika, drogę do Rdzenia ma 10 urządzeń,
  a redukcja ryzyka rośnie z 30,5% do 38,9%. Możliwe poprawki (zmiana modelu – wymaga decyzji, testów i opisu tutaj):
  dzielnik zależny od wielkości systemu (np. od ΣK wszystkich urządzeń IoT), łagodne nasycenie zamiast `min`,
  osobny składnik za drogę do Rdzenia.
- **W5. Dosłowne „wyższe Z nie pogarsza strefy” nie zachodzi** (§9.4).
- **W6. Wyjątków do NAS nie usuwa przydział.** W dom_rodzinny 5 wyjątków (3 do NAS) zostaje przy każdym λ ≤ 8;
  λ zmienia przydział dopiero przy 8,25. Drogi do Rdzenia usuwa dopiero zmiana konfiguracji urządzeń (rezygnacja
  z zapisu na NAS) – raport powinien ją podpowiadać jako działanie, którego solver nie wykona sam.

### 9.4. Własności modelu sprawdzane testami

`tests/test_properties.py` – na 16 losowych małych domach (stałe ziarna, pełne przeszukanie, więc wynik jest
optimum) i na scenariuszach:

| Własność | Dlaczego zachodzi |
|---|---|
| 0 ≤ Z ≤ 10, R ≥ 0, 0 ≤ I ≤ limit; S1 tylko przy Z ≥ próg; Zigbee w strefie huba | definicje |
| R_efekt każdego urządzenia po segmentacji ≤ w płaskiej sieci | komponent po segmentacji ⊆ komponent w płaskiej sieci; droga do Rdzenia tylko przez wyjątek do NAS |
| J* nie maleje z λ, liczba wyjątków nie rośnie, ryzyko nie maleje | dla λ₁ < λ₂ z optymalności: (λ₂ − λ₁)(f₂ − f₁) ≤ 0 |
| J*(3 sieci) ≤ J*(2) ≤ J*(1) | strefy przy mniejszej liczbie sieci są podzbiorem |
| wyższe Z urządzenia nie zwiększa J* i nie odbiera kandydata S1 | R maleje, zbiór dopuszczalny rośnie |
| **urządzenie bardziej zaufane nie jest silniej izolowane**: przy wzroście Z (bez przekroczenia progu S1) jego I w optimum nie maleje | J = w·(1 + Iᵢ) + reszta, w = Rᵢ·Eᵢ maleje; z optymalności obu rozwiązań (w₁ − w₂)(I₁ − I₂) ≤ 0 |
| `unknown` nie podnosi Z; lepsza wartość `tested` nie obniża Z | `unknown` → najgorszy poziom; Z rośnie z punktami |
| przemnożenie wszystkich wag przez stałą nie zmienia wyniku | Z = Σ wᵢ·pᵢ / Σ wᵢ |
| dodanie urządzenia nie zmniejsza J* | obcięcie przydziału nie zwiększa żadnego składnika J |
| kolejność urządzeń i pomieszczenia nie zmieniają J* | pomieszczenie jest etykietą; kolejność rozstrzyga tylko remisy |
| J* monotoniczne w parametrach z §9.1 | §9.1 (losowe domy; dom_rodzinny i dom_audyt w testach `slow`) |

Dosłowna wersja „wyższe Z nie przenosi urządzenia do strefy o mniejszym zaufaniu” (S1 → S2 → S3) **nie zachodzi**:
na scenariuszach dom_rodzinny, mieszkanie_zigbee i dom_audyt (λ ∈ {0; 0,5; 1; 2; 3; 5}, 2–3 sieci, Z + 0,25…3)
narusza ją 6 z 1500 przypadków, wszystkie przy λ = 0, gdy etykiety stref są wymienne. Przy λ > 0 przykład daje mały
dom (losowy, ziarno 101, λ = 1; test `test_higher_z_can_move_valuable_target_out_of_s1`): zamek z Z + 1 przechodzi
z S1 do S2. Jego własne ryzyko maleje, ale K = 10 nadal podnosi I sąsiadów, więc optimum odsuwa cenny cel od strefy
S1 (I zamka przy tym rośnie, zgodnie z własnością z tabeli). Model traktuje
strefy jako grupy izolacji, a nie poziomy zaufania – S2 nie jest „gorsza” od S1, tylko ma inną politykę przepływów.
Jeśli raport ma przedstawiać strefy jako poziomy zaufania, potrzebny jest dodatkowy warunek w modelu (do decyzji).

## 10. Scenariusze i wydajność

Pięć scenariuszy wbudowanych (od 2026-12-11; zastąpiły dom7 z wariantami, mieszkanie, dom_wifi, dom_monitoring
i duzy_dom). Każdy jest profilowany pod jeden problem; `tests/test_scenarios.py` sprawdza, że problem jest widoczny
w wyniku. Urządzenia to archetypy; wartości `overrides` w mieszkanie_zigbee i dom_audyt to hipotetyczne pomiary.

| Scenariusz | Urządzenia (IoT) | Sieci | Problem |
|---|---|---|---|
| `dom_rodzinny.yaml` | 20 (17), 7 pomieszczeń | 3 | **referencyjny** (studium przypadku): NAS jako ujście do Rdzenia – 3 urządzenia z zapisem na NAS, wyjątki nieusuwalne przydziałem (W6); ta sama klasa kamer przez VPN i chmurę (E = 0,55 / 1) |
| `kawalerka.yaml` | 9 (7) | 1 | router operatora z jedną siecią gościnną: wszystko w S3, zamek dzieli strefę z tanią kamerą, sterowanie z telefonu wymaga wyjątków; sama separacja Rdzenia (bez NAS) daje 43% redukcji |
| `mieszkanie_zigbee.yaml` | 16 (14) | 2 | hub z 10 urządzeniami Zigbee jako jedna jednostka izolacji (ΣK = 45 > 40); jeden słaby czujnik blokuje hub w S1 (P2), bez S2 zostaje kwarantanna |
| `dom_audyt.yaml` | 16 (13) | 3 | proweniencja `tested`: pary zmierzony / niezmierzony egzemplarz tego samego archetypu trafiają do różnych stref; kruchość przy progu S1 (W2) |
| `dom_wielopokoleniowy.yaml` | 62 (54), 16 pomieszczeń | 3 | skala: ok. 8,4·10¹¹ kombinacji, tylko heurystyka; nasycenie I (W4) |

Czasy (Python 3.13, Windows, jeden rdzeń; orientacyjne): dom_rodzinny – 0,15 s (pełne przeszukanie 15 552 kombinacji),
dom_audyt – 0,1 s (11 664); dom_wielopokoleniowy – 0,04 s (heurystyka), analiza z wrażliwością Z ± 1 i próbą
weryfikacji – 2,6 s; `--sweep all` dla dom_rodzinny – ok. 45 s, dla dom_wielopokoleniowy – ok. 12 s.
Jakość heurystyki w dom_wielopokoleniowy (bez pełnego przeszukania): 600 dodatkowych startów (30 ziaren × 20) przy
λ ∈ {0; 0,5; 1; 2; 3} nie znalazło lepszego J; test `slow` sprawdza 10 ziaren × 10 startów.
Testy wydajności (`tests/test_scenarios.py`) mają limity z dużym zapasem (5 s, 30 s, 60 s).
