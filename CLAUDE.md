# Projekt: framework segmentacji sieci smart home (Bezpieczeństwo systemów IoT)

## Cel
Framework, który na podstawie konfiguracji domu (archetypy urządzeń IoT, pomieszczenia, ustawienia)
sam ocenia urządzenia, przydziela je do stref sieci i generuje dozwolone przepływy.
Ocena jest zależna od całego systemu, nie tylko od pojedynczego urządzenia.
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

## Model (stan z prototypu `prototype/prototyp-segmentacja-iot.html`)
- Z = Σ wᵢ·pᵢ / Σ wᵢ (6 kryteriów, skala 0–10)
- K = max punktów funkcji urządzenia
- R = (10 − Z)·(0,4 + 0,06·K)            ← współczynniki = ZAŁOŻENIE, do kalibracji
- E = 1 / 0,55 / 0,35 (chmura / VPN / brak zdalnego lub Zigbee)
- I = min(3; ΣK osiągalnych / 40 + 1 jeśli osiągalny Rdzeń)
- R_efekt = R·E·(1+I);  J = Σ R_efekt + λ·liczba wyjątków przepływów
- Strefy: C (Rdzeń), S1 (Z ≥ próg), S2 (lokalne), S3 (kwarantanna). Zigbee dziedziczy strefę huba.
- Przydział: przeszukiwanie lokalne z wieloma startami; weryfikacja pełnym przeszukaniem.
- Silnik (`engine/`) wprowadza poprawki P1–P5 względem prototypu, przełączane w `data/rubric.yaml`
  (`model.options`); opis i wpływ na scenariusze: `docs/model.md`, sekcja „Różnice względem prototypu”.
  Test regresji z prototypem (dom7 + fixture) został usunięty razem ze scenariuszem dom7 – `--prototype-compat` nie jest
  już porównywany z wynikami prototypu.
- Etap 2 (wrażliwość i kalibracja): `engine/experiments.py` (`--sweep`), własności modelu w `tests/test_properties.py`,
  wnioski W1–W5 w `docs/model.md` §9. Współczynniki nie zostały zmienione – nadal ZAŁOŻENIE.
  Dosłowne „wyższe Z nie pogarsza strefy” NIE zachodzi (§9.4); zachodzi: bardziej zaufane urządzenie nie jest silniej izolowane.
- Etap 3 (API): FastAPI w `app/` – cienka warstwa nad silnikiem (bez logiki modelu), opis w `docs/api.md`.
  `app/service.py` nie zależy od FastAPI; testy `tests/test_api.py` porównują odpowiedzi API z wynikiem silnika.
- Etap 4 (frontend): React 19 + TypeScript + Vite + Tailwind 4, źródła w `frontend/`, build do `app/static/` (w repozytorium,
  serwowany pod `/ui/`), opis `docs/frontend.md`. Nie odwzorowuje prototypu. Frontend NIE liczy modelu – edytuje scenariusz
  i wyświetla odpowiedzi API. Kontrakt: `frontend/src/api/types.ts` (pola wymagane ↔ odpowiedzi API) i wywołania tylko
  w `frontend/src/api/client.ts` – pilnuje `tests/test_frontend.py` (zmiana struktury odpowiedzi API → aktualizacja `types.ts`,
  widoków i próbek w teście). Po zmianie źródeł: `npm run build` i zatwierdzić `app/static/`. Strefy w kolorach kategorialnych, nie jako ranking.

## Struktura repozytorium (docelowa)
- `engine/` – czysty silnik bez UI (schemat, punktacja, graf, solver, przepływy, eksporty, eksperymenty)
- `data/rubric.yaml`, `data/archetypes.yaml` – wiedza frameworku (dane, nie kod)
- `scenarios/` – 5 konfiguracji domów, każda profilowana pod jeden problem (`docs/model.md` §10): dom_rodzinny (referencyjny:
  NAS jako ujście do Rdzenia, dostęp zdalny), kawalerka (1 sieć IoT), mieszkanie_zigbee (hub jako punkt koncentracji, P2),
  dom_audyt (proweniencja `tested`, kruchość przy progu S1), dom_wielopokoleniowy (skala, nasycenie I)
- `tests/` – testy jednostkowe i scenariuszowe
- `app/` – API HTTP (FastAPI: `api.py`, modele żądań `models.py`, warstwa usług `service.py`) i zbudowany frontend `app/static/`
- `frontend/` – źródła interfejsu (React + TypeScript + Vite); `node_modules/` poza repozytorium
- `docs/` – dokumentacja projektu
- `prototype/` – prototyp referencyjny (nie rozwijać, tylko porównywać wyniki)

## Polecenia
Stos: Python ≥ 3.11, PyYAML, pytest; API: FastAPI + uvicorn (dodatek `[api]`, testy: httpx2). Środowisko w `.venv` (Windows: `.venv\Scripts\python.exe`).
- Instalacja: `python -m venv .venv` i `.venv\Scripts\python.exe -m pip install -e ".[dev]"`
- Testy: `.venv\Scripts\python.exe -m pytest` (bez wolnych: `-m "not slow"`)
- Analiza: `.venv\Scripts\python.exe -m engine scenarios/dom_rodzinny.yaml [--format md|csv|json|nft] [--lam 1] [--networks 3] [--verify] [--sensitivity] [--prototype-compat] [-o plik]`
- Wrażliwość na współczynniki: `... -m engine scenarios/dom_rodzinny.yaml --sweep PARAM [--values 0.02:0.12:0.01]` | `--sweep all` | `--sweep a,b` | `--sweep list` (formaty md|csv|json)
- API + frontend: `.venv\Scripts\python.exe -m app [--port 8000] [--reload]` → http://127.0.0.1:8000/ (GUI), /docs (OpenAPI)
- Frontend (Node ≥ 20, w `frontend/`): `npm install`, `npm run dev` (http://127.0.0.1:5173/ui/, wymaga działającego `python -m app`), `npm run build` (typy + build do `app/static/`), `npm test` (vitest)

## Konwencje
- Silnik deterministyczny: stałe ziarno, wynik zależy tylko od wejścia.
- Testy przed zmianą modelu; testy scenariuszy (`tests/test_scenarios.py`) pilnują problemu, pod który profilowany jest
  każdy scenariusz – zmiana wyniku scenariusza wymaga opisu w `docs/model.md`.
- Komunikaty i dokumentacja po polsku, identyfikatory w kodzie po angielsku.
