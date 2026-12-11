# Projekt: framework segmentacji sieci smart home (Bezpieczeństwo systemów IoT)

## Cel
Framework, który na podstawie konfiguracji domu (archetypy urządzeń IoT, pomieszczenia, ustawienia)
sam ocenia urządzenia, przydziela je do stref sieci i generuje dozwolone przepływy.
Ocena jest zależna od całego systemu, nie tylko od pojedynczego urządzenia.
Przydział regułami decyzyjnymi – każda strefa ma jednozdaniowe uzasadnienie.
Studium przypadku: dom z 7 pomieszczeniami, 20 urządzeń (`scenarios/dom_rodzinny.yaml` – scenariusz referencyjny).

## Zasady merytoryczne (ważniejsze niż kod)
- Każde kryterium, waga i wartość punktowa ma pole `source`. Bez źródła = oznacz jako ZAŁOŻENIE.
- Nie wymyślaj podatności ani numerów punktów norm. Gdy nie wiesz – zostaw TODO do weryfikacji.
- Urządzenia to archetypy, nie konkretne produkty/marki.
- Każdy atrybut ma proweniencję: declared / tested / assumed / unknown. `unknown` → najgorsza wartość skali.
- Zmiana modelu (wzoru, wag) wymaga aktualizacji `docs/model.md` i testów.

## Źródła referencyjne
- ETSI EN 303 645 V3.1.3 (2024-09) – kryteria osi Z. Provisions sprawdzone z tekstem V3.1.3 (klauzule jak w V2.1.1;
  provisions *Void* w V3.1.3 nie cytować). Zestawienie i stan weryfikacji wszystkich źródeł: `docs/sources.md`.
- ETSI TS 103 701 V2.1.1 (2025-05) – grupy testów (proweniencja `tested`); ETSI TR 103 621 V2.1.1 (2025-07) – przykłady wdrożeń.
- ITU-T Y.2060, IoT-A ARM, IoT World Forum (7 poziomów) – uzasadnienie warstw i punktów egzekwowania
  (IoT-A: sprawdzony rozdz. 7; IoT World Forum: biała księga 2014 sprawdzona, egzemplarz oznaczony jako DRAFT).
- RFC 8520 (MUD), NIST SP 1800-15 – wzorzec kontraktów przepływów.
- Cyber Resilience Act (UE 2024/2847) – aktualizacje, zgłaszanie podatności.

## Model (reguły decyzyjne, opis: `docs/model.md`)
- Z = Σ wᵢ·pᵢ / Σ wᵢ (6 kryteriów EN 303 645, skala 0–10); K = max punktów funkcji urządzenia
- Słabe urządzenie: Z < `s1_gate` (6) albo blokada – poziom z `violates` (niespełnione provision obowiązkowe EN 303 645:
  5.1-1, 5.2-1, 5.3-2, 5.5-1; `unknown` też blokuje); cenny cel: K ≥ `target_threshold` (7) – progi = ZAŁOŻENIE
- Najpierw przepływy danych (`engine/flows.py`): cloud, upd, cli (z Rdzenia), nas (do Rdzenia), radio; każdy niesie
  kategorie danych z funkcji (`data_categories` w rubryce; hub niesie też dane swoich Zigbee).
- Przydział regułami R0–R7 (pierwsza pasująca): R0 Rdzeń → C; R1 Zigbee z hubem → strefa huba; R2 Zigbee bez huba → X;
  R3 blokada → S3; R4 Z < próg → S3; R5 brak przepływu do chmury → S2; R6 przepływ do chmury → S1;
  R7 strefy z R5/R6 brak przy tej liczbie sieci → najbliższa dostępna (S2 → S1 → S3). Słabe urządzenie IP zawsze w S3.
  Hub: dziedziczy blokady swoich Zigbee, Z = min(Z huba, Z jego Zigbee) – najsłabsze ogniwo.
- Reguły przepływów F1–F7: F1 radio; F2 do NAS ze słabego → odrzucony; F3 do NAS, w strefie słabe → odrzucony;
  F4 inne do NAS → wyjątek; F5 do chmury z danymi wrażliwymi przy słabym „enc” → warunkowy; F6 w polityce → dozwolony;
  F7 inne poza polityką → wyjątek dla urządzenia. Po segmentacji żadne słabe urządzenie nie ma drogi do Rdzenia.
- Miara efektu: ścieżki ataku (słabe urządzenie → cenny cel w tej samej strefie; → Rdzeń przez wyjątek do NAS w strefie),
  płaska sieć vs segmentacja, liczba odrzuconych przepływów. Raport prywatności: dane wrażliwe w przepływach do chmury
  z poziomem „enc”. Rekomendacje: blokady, najsłabsze ogniwo huba, odrzucone przepływy, F5, cenne cele po R7.
- Uproszczenie z 2026-12-11: usunięto R, E, I, J, λ, solver, poprawki P1–P5, tryb zgodności z prototypem
  i analizę wrażliwości (`--sweep`). Poprzedni model jest w tagu git `v1-pelny-model` – nie przywracać bez decyzji użytkownika.
- API: FastAPI w `app/` – cienka warstwa nad silnikiem (bez logiki modelu), opis w `docs/api.md`.
  `app/service.py` nie zależy od FastAPI; testy `tests/test_api.py` porównują odpowiedzi API z wynikiem silnika.
- Interfejs: React 19 + TypeScript + Vite w `frontend/` (od 2026-12-11 zamiast Streamlit – ten jest w historii git),
  opis `docs/frontend.md`. Zbudowany do `app/static/` (commitowany) i serwowany przez API pod `/` – uruchomienie bez Node.
  NIE liczy modelu – edytuje scenariusz i wyświetla wynik z `POST /api/view` (`svc.view_payload`: to_dict + uzasadnienia
  + opisy, wniosek, kolory). Schemat sieci: DOT z `app/diagram.py` (`POST /api/diagram`; strefy, urządzenia `id=dev-<id>`,
  przepływy wg statusu F1–F7, ścieżki ataku; widok płaskiej sieci) rysowany w przeglądarce przez Graphviz WASM
  (`@viz-js/viz`), z przybliżaniem i kliknięciem urządzenia → panel uzasadnienia. Zakładki: Przegląd, Schemat sieci,
  Urządzenia, Przepływy i ataki, Konfiguracja, Eksport. Testy: `tests/test_diagram.py`, `tests/test_api.py`,
  `frontend/src/lib/lib.test.ts` (Vitest). Strefy w kolorach kategorialnych (`app.diagram.palette()`), kod strefy
  zawsze tekstem; czytelność ważniejsza niż gęstość informacji.

## Struktura repozytorium (docelowa)
- `engine/` – czysty silnik bez UI (schemat, punktacja, reguły i ścieżki ataku `rules.py`, przepływy, wynik, eksporty)
- `data/rubric.yaml`, `data/archetypes.yaml` – wiedza frameworku (dane, nie kod)
- `scenarios/` – 3 konfiguracje domów, każda profilowana pod jeden problem (`docs/model.md` §8): dom_rodzinny (referencyjny:
  NAS jako droga do Rdzenia, VPN vs chmura), kawalerka (1 sieć IoT), mieszkanie_zigbee (najsłabsze ogniwo huba, `tested`)
- `tests/` – testy jednostkowe i scenariuszowe
- `app/` – API HTTP (FastAPI: `api.py`, modele żądań `models.py`), warstwa usług `service.py` (bez FastAPI),
  schemat sieci DOT `diagram.py`, zbudowany frontend `static/`
- `frontend/` – źródła interfejsu React (`src/views`, `src/components`, `src/lib`); `npm run build` → `app/static/`
- `docs/` – dokumentacja projektu
- `prototype/` – pierwszy prototyp (materiał historyczny; model optymalizacyjny, nie rozwijać)

## Polecenia
Stos: Python ≥ 3.11, PyYAML, pytest; API: FastAPI + uvicorn (dodatek `[api]`, testy: httpx2); GUI: React + TypeScript + Vite
(Node ≥ 20 tylko do zmian w `frontend/`). Środowisko w `.venv` (Windows: `.venv\Scripts\python.exe`).
- Instalacja: `python -m venv .venv` i `.venv\Scripts\python.exe -m pip install -e ".[dev]"`
- Testy: `.venv\Scripts\python.exe -m pytest`
- Analiza: `.venv\Scripts\python.exe -m engine scenarios/dom_rodzinny.yaml [--format md|json|nft] [--networks 3] [-o plik]`
- Interfejs + API: `.venv\Scripts\python.exe -m app [--port 8000] [--reload]` → http://127.0.0.1:8000/ (interfejs), /docs (OpenAPI)
- Frontend (w `frontend/`): `npm install`, `npm run dev` (port 5173, /api → 8000), `npm test`, `npm run build` (→ `app/static/`,
  zbudowane pliki commitować razem ze źródłami)

## Konwencje
- Silnik deterministyczny: stałe ziarno, wynik zależy tylko od wejścia.
- Testy przed zmianą modelu; reguły pilnuje `tests/test_rules.py`, a testy scenariuszy (`tests/test_scenarios.py`) –
  problemu, pod który profilowany jest każdy scenariusz. Zmiana wyniku scenariusza wymaga opisu w `docs/model.md`.
- Komunikaty i dokumentacja po polsku, identyfikatory w kodzie po angielsku.
