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

## 9. Wrażliwość i kalibracja (etap 2)

Moduł `engine/experiments.py`, w CLI opcja `--sweep`. Analiza „jeden parametr naraz” (OAT): zmieniamy jeden
współczynnik rubryki albo λ, resztę zostawiamy i ponownie wyznaczamy przydział. Wartości w `data/rubric.yaml`
**nie zostały zmienione** – etap 2 mierzy, które z nich decydują o wyniku; wszystkie pozostają ZAŁOŻENIEM.

```
python -m engine scenarios/dom7.yaml --sweep list                           # rejestr 45 parametrów
python -m engine scenarios/dom7.yaml --sweep s1_gate --values 4:9:0.5       # przemiatanie jednego parametru
python -m engine scenarios/dom7.yaml --sweep all [-f csv|json] [-o plik]    # podsumowanie wszystkich
python -m engine scenarios/dom7.yaml --sweep impact_cap,lambda              # podsumowanie wybranych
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

Pełny raport dom7: `docs/wrazliwosc_dom7.md` (regeneracja: `python -m engine scenarios/dom7.yaml --sweep all -o docs/wrazliwosc_dom7.md`).

| Scenariusz | Metoda | Parametry zmieniające przydział | Zmiana już przy najmniejszym zaburzeniu |
|---|---|---|---|
| dom7 | pełne przeszukanie | 5 z 45: `impact_k_divisor` (−25%), `s1_gate` (−1, +2 pkt), `impact_core_bonus` (−50%), `lambda` (−1), `impact_cap` (−50%) | brak |
| mieszkanie | pełne przeszukanie | 1 z 45: `s1_gate` (−1 pkt: Smart TV do S1; +2 pkt: hub z Zigbee do S3) | brak |
| dom_wifi | pełne przeszukanie | 10 z 45 | 6 parametrów; prawie zawsze ta sama zmiana: pralka S2 ↔ S3 |
| dom_monitoring | pełne przeszukanie | 9 z 45 | `s1_gate` +0,5: Smart TV (Z = 6,35) traci S1, zmiana 12 stref |
| duzy_dom | heurystyka | 11 z 45 | 4 parametry; głównie pralka S3 ↔ S2 i liczba tanich kamer w S2/S3 |

Naruszeń oczekiwanej monotoniczności: 0 (we wszystkich scenariuszach rozwiązywanych pełnym przeszukaniem).

### 9.3. Wnioski do kalibracji

- **W1. Oś Z nie decyduje o przydziale dom7 w badanym zakresie.** Wagi ±50% i punkty skal ±2 pkt nie zmieniają
  żadnej strefy (zmieniają J o ≤ 6%). O przydziale decydują: wzór I (`impact_k_divisor`, `impact_cap`,
  `impact_core_bonus`), próg S1 i λ. Kalibrację warto zacząć od nich, a wagi kryteriów można uzasadniać
  statusem M/R provisions (`docs/sources.md` §2) bez ryzyka przebudowy wyniku.
- **W2. Próg S1 działa skokowo, a progi to Z urządzeń.** W dom7 przydział zmienia się dokładnie przy 5,35 (Smart TV),
  7,05 (urządzenia Zigbee – poprawka P2 blokuje hub) i 8,0 (głośnik); każda wartość progu między 5,35 a 7,05 daje
  ten sam wynik. Urządzenie tuż nad progiem jest punktem kruchym: w dom_monitoring Smart TV ma zapas 0,35 i
  przekroczenie go (próg 6,5 albo −2 pkt dla `tls`, `auto` lub `unique`) przebudowuje 12 stref.
- **W3. Bliskie remisy są tanie.** W dom_wifi i w dużym domu najmniejsze zaburzenia przenoszą pralkę (K = 4,
  Z = 5,45) między S2 i S3; różnica J między tymi wariantami jest rzędu ułamka punktu. Taka zmiana nie oznacza
  niestabilności modelu, ale w raporcie warto ją pokazywać jako „strefa do wyboru”.
- **W4. Nasycenie I w dużych domach (do decyzji).** Współczynniki I (dzielnik 40, limit 3) pasują do domu
  z ok. 20 urządzeniami: w dom7 po segmentacji żadne urządzenie nie osiąga limitu. W duzy_dom (53 urządzenia IoT)
  limit osiąga 33 urządzenia – dołożenie kolejnego urządzenia do nasyconej strefy nic nie kosztuje jej członków,
  więc optimum tworzy jedną dużą strefę S1 z kamerą zapisującą na NAS, przez co **38 z 53** urządzeń ma po
  segmentacji drogę do Rdzenia. Przy `impact_k_divisor` = 60 nasycenie znika, a drogę do Rdzenia ma 8 urządzeń.
  Możliwe poprawki (zmiana modelu – wymaga decyzji, testów i opisu tutaj): dzielnik zależny od wielkości systemu
  (np. od ΣK wszystkich urządzeń IoT), łagodne nasycenie zamiast `min`, osobny składnik za drogę do Rdzenia.
- **W5. Dosłowne „wyższe Z nie pogarsza strefy” nie zachodzi** (§9.4).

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
| J* monotoniczne w parametrach z §9.1 | §9.1 (losowe domy; dom7 i dom_monitoring w testach `slow`) |

Dosłowna wersja „wyższe Z nie przenosi urządzenia do strefy o mniejszym zaufaniu” (S1 → S2 → S3) **nie zachodzi**:
na scenariuszach dom7 i pokazach (λ ∈ {0; 0,5; 1; 2; 3; 5}, 2–3 sieci, Z + 0,25…3) narusza ją 56 z 2640 przypadków,
z tego część przy λ = 0, gdy etykiety stref są wymienne. Przykład (test `test_higher_z_can_move_valuable_target_out_of_s1`):
dom7, λ = 0,5 – zamek z Z + 1 przechodzi z S1 do S2. Jego własne ryzyko maleje, ale K = 10 nadal podnosi I sąsiadów,
więc optimum odsuwa cenny cel od strefy S1 (I zamka przy tym rośnie, zgodnie z własnością z tabeli). Model traktuje
strefy jako grupy izolacji, a nie poziomy zaufania – S2 nie jest „gorsza” od S1, tylko ma inną politykę przepływów.
Jeśli raport ma przedstawiać strefy jako poziomy zaufania, potrzebny jest dodatkowy warunek w modelu (do decyzji).

## 10. Scenariusze i wydajność

| Scenariusz | Urządzenia (IoT) | Sieci | Co sprawdza |
|---|---|---|---|
| `dom7.yaml` + 3 warianty | 20 (17) | 3 / 1 | studium przypadku i pokazy prototypu (test regresji) |
| `mieszkanie.yaml` | 12 (10) | 2 | brak strefy S2; hub z dostępem przez chmurę |
| `dom_wifi.yaml` | 14 (12) | 3 | brak huba i NAS – drogi do Rdzenia tylko w płaskiej sieci |
| `dom_monitoring.yaml` | 17 (14) | 3 | wiele przepływów do NAS, E = 1 / 0,55 / 0,35, proweniencja `tested` (hipotetyczne pomiary) |
| `duzy_dom.yaml` | 60 (53) | 3 | wydajność: ok. 5,6·10¹¹ kombinacji, tylko heurystyka |

Czasy (Python 3.13, Windows, jeden rdzeń; orientacyjne): dom7 – 0,14 s (pełne przeszukanie 10 368 kombinacji);
duzy_dom – 0,06 s (heurystyka), analiza z wrażliwością Z ± 1 i próbą weryfikacji – 3,6 s; dom 2× większy
(118 urządzeń) – 0,3 s, 4× większy (234) – 1,3 s; `--sweep all` dla dom7 – ok. 30 s (≈ 270 rozwiązań).
Jakość heurystyki w duzy_dom (bez pełnego przeszukania): 600 dodatkowych startów (30 ziaren × 20) przy
λ ∈ {0; 0,5; 1; 2; 3} nie znalazło lepszego J; test `slow` sprawdza 10 ziaren × 10 startów.
Testy wydajności (`tests/test_scenarios.py`) mają limity z dużym zapasem (5 s, 30 s, 60 s).

Etap 2 przyspieszył też funkcję celu i pełne przeszukanie (krotki zamiast słowników, `itertools.product`
w tej samej kolejności wyliczania) – bez zmiany wyników; test regresji z prototypem przechodzi bez zmian.
