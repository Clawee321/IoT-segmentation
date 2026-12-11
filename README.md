# Segmentacja sieci smart home – framework oceny urządzeń IoT

Projekt z przedmiotu *Bezpieczeństwo systemów IoT*. Framework na podstawie konfiguracji domu (archetypy urządzeń IoT,
pomieszczenia, liczba sieci IoT na routerze) sam ocenia urządzenia, przydziela je do stref sieci i ustala, które
przepływy danych są dozwolone. Ocena zależy od całego systemu, nie tylko od pojedynczego urządzenia (np. hub Zigbee
jest tak silny, jak najsłabsze urządzenie w jego sieci). Każda decyzja wynika z reguły i ma jednozdaniowe uzasadnienie.

Urządzenia to archetypy (klasy urządzeń), nie konkretne produkty. Kryteria oceny pochodzą z ETSI EN 303 645,
wzorzec kontraktów przepływów z RFC 8520 (MUD) i NIST SP 1800-15 – zestawienie źródeł: [docs/sources.md](docs/sources.md).

## Uruchomienie

Wymagany Python ≥ 3.11 (Node nie jest potrzebny – zbudowany interfejs jest w repozytorium).

```
python -m venv .venv
.venv\Scripts\python.exe -m pip install -e ".[dev]"
.venv\Scripts\python.exe -m app
```

Interfejs: http://127.0.0.1:8000/ · dokumentacja API (OpenAPI): http://127.0.0.1:8000/docs

Analiza w wierszu poleceń (raport Markdown, JSON albo szkic reguł nftables):

```
.venv\Scripts\python.exe -m engine scenarios/dom_rodzinny.yaml [--format md|json|nft] [--networks 1|2|3] [-o plik]
```

Testy: `.venv\Scripts\python.exe -m pytest` (silnik, reguły, scenariusze, API, schemat sieci);
interfejs: `npm test` w `frontend/`.

## Jak działa model

1. **Ocena urządzenia.** Z = średnia ważona 6 kryteriów EN 303 645 (skala 0–10); K = waga funkcji urządzenia.
   Urządzenie jest *słabe*, gdy Z < 6 albo nie spełnia wymagania obowiązkowego (5.1-1 hasła domyślne, 5.2-1 zgłaszanie
   podatności, 5.3-2 aktualizacje, 5.5-1 szyfrowanie); *cenny cel*, gdy K ≥ 7. Atrybut o proweniencji `unknown`
   dostaje najgorszą wartość skali.
2. **Przydział stref – reguły R0–R7** (pierwsza pasująca): Rdzeń (zasoby domowników) → Zigbee w strefie huba →
   słabe do kwarantanny S3 → bez chmury do S2 (lokalne) → z chmurą do S1 (zaufane) → gdy strefy brak przy danej
   liczbie sieci, najbliższa dostępna (R7).
3. **Decyzje przepływów – reguły F1–F7**: przepływ do NAS w Rdzeniu dostaje wyjątek tylko urządzenie, które nie jest
   słabe i nie dzieli strefy ze słabymi (inaczej – odrzucony, utrata funkcji); dane wrażliwe do chmury przez słabo
   szyfrowany kanał – przepływ warunkowy.

**Miara efektu**: ścieżki ataku (słabe urządzenie → cenny cel w tej samej strefie albo → Rdzeń) w płaskiej sieci
i po segmentacji. Pełny opis: [docs/model.md](docs/model.md).

## Scenariusze

Każdy scenariusz pokazuje jeden problem (pilnuje go `tests/test_scenarios.py`).

| Scenariusz | Urządzenia | Sieci IoT | Problem | Wynik |
|---|---|---|---|---|
| `dom_rodzinny` (referencyjny) | 20, 7 pomieszczeń | 3 | NAS jako droga do Rdzenia; ta sama klasa kamer przez VPN i przez chmurę | ścieżki ataku 40 → 10, drogi do Rdzenia 6 → 0; słaba TV traci odtwarzanie z NAS (F2) |
| `kawalerka` | 9 | 1 | router z jedną siecią IoT | ścieżki 18 → 18 – zysk tylko w odcięciu Rdzenia; rekomendacja drugiej sieci |
| `mieszkanie_zigbee` | 16 | 2 | najsłabsze ogniwo: zmierzony czujnik bez aktualizacji przenosi hub i całą sieć Zigbee do S3 | ścieżki 10 → 7, drogi do Rdzenia 3 → 0 |

## Ścieżka pokazu (ok. 5 minut)

1. **Przegląd** (`dom_rodzinny`): wniosek, ścieżki ataku 40 → 10, drogi do Rdzenia 6 → 0, karty stref.
2. **Schemat sieci**: strefy i przepływy; kliknięcie TV → panel: Z = 5,35 < 6 → S3 (R4), odtwarzanie z NAS odrzucone (F2).
3. **Urządzenia**: ta sama klasa kamer – przy wejściu (VPN) w S2, w ogrodzie (chmura) w S1; hub „8,50 → 7,05”
   (najsłabsze ogniwo); niania i tanie żarówki zablokowane wymaganiami obowiązkowymi (R3).
4. **Przepływy i ataki**: wyjątki do NAS (F4), dane wrażliwe do chmury – niania bez szyfrowania (F5).
5. **Liczba sieci IoT = 1** (pasek górny): wszystko w S3, ścieżki 40 → 40, kamery tracą zapis na NAS (F3) – efekt R7.
6. **Scenariusz `mieszkanie_zigbee`**: jeden czujnik z pomiarem (`tested`) przenosi hub z Z = 8,5 do kwarantanny.

## Struktura

| Katalog | Zawartość |
|---|---|
| `engine/` | silnik bez interfejsu: schemat danych, punktacja, przepływy, reguły, ścieżki ataku, eksporty |
| `data/` | wiedza frameworku: `rubric.yaml` (kryteria, wagi, progi, polityka stref), `archetypes.yaml` |
| `scenarios/` | 3 konfiguracje domów |
| `app/` | API FastAPI (cienka warstwa nad silnikiem), schemat sieci w DOT, zbudowany interfejs `static/` |
| `frontend/` | źródła interfejsu React + TypeScript ([docs/frontend.md](docs/frontend.md)) |
| `tests/` | testy jednostkowe, scenariuszowe i API |
| `docs/` | [model](docs/model.md), [źródła](docs/sources.md), [API](docs/api.md), [interfejs](docs/frontend.md) |
| `prototype/` | pierwszy prototyp (model optymalizacyjny, materiał historyczny) |

## Założenia i otwarte kwestie

- Wagi kryteriów, punkty skal, punkty funkcji K oraz progi (Z < 6 – słabe, K ≥ 7 – cenny cel) są oznaczone jako
  **ZAŁOŻENIE** – nie wynikają z normy.
- Wartości archetypów to hipotezy o klasach urządzeń; pomiar egzemplarza wpisuje się w scenariuszu jako `overrides`
  (proweniencja `tested`).
- Do weryfikacji ([docs/sources.md](docs/sources.md) §8): sprostowania CRA w wersji skonsolidowanej EUR-Lex;
  deklarowane szyfrowanie (`enc`) w archetypach Zigbee.
- Poprzednia, rozbudowana wersja modelu (optymalizacja funkcji celu) jest w tagu git `v1-pelny-model`.
