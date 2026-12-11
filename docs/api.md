# API HTTP (etap 3)

Cienka warstwa FastAPI nad silnikiem (`app/`). API nie ma własnej logiki modelu: buduje scenariusz
(`merge_scenario` + `build_scenario`), wywołuje `analyze` i zwraca wynik funkcji eksportu (`to_dict`,
`to_markdown`, `to_csv`, `to_nftables`) albo eksperymentów (`experiments.sweep`, `summary`).
Testy (`tests/test_api.py`) sprawdzają, że odpowiedź API jest identyczna z wynikiem silnika dla tego samego wejścia.

## Uruchomienie

```
.venv\Scripts\python.exe -m pip install -e ".[dev]"     # albo ".[api]" bez narzędzi testowych
.venv\Scripts\python.exe -m app [--host 127.0.0.1] [--port 8000] [--reload]
```

Interfejs w przeglądarce: `http://127.0.0.1:8000/` (→ `/ui/`, opis w `docs/frontend.md`). Dokumentacja interaktywna (OpenAPI): `http://127.0.0.1:8000/docs`. Domyślnie serwer nasłuchuje tylko lokalnie;
API nie ma uwierzytelniania ani CORS – nie wystawiać go poza komputer bez dodatkowej warstwy.

## Punkty końcowe

| Metoda i ścieżka | Opis | Odpowiednik w CLI |
|---|---|---|
| `GET /api/health` | stan usługi | – |
| `GET /api/rubric` | kryteria osi Z (z poziomami, wagami i źródłami), funkcje K, strefy, współczynniki, sieci | – |
| `GET /api/archetypes` | archetypy z atrybutami i proweniencją | – |
| `GET /api/scenarios` | lista scenariuszy wbudowanych (`scenarios/*.yaml`) | – |
| `GET /api/scenarios/{id}` | definicja scenariusza po rozwinięciu `extends` (format żądania) + ostrzeżenia | – |
| `GET /api/scenarios/{id}/analysis` | analiza scenariusza wbudowanego; parametry jak niżej, w zapytaniu | `python -m engine scenarios/{id}.yaml` |
| `POST /api/analyze?format=json\|md\|csv\|nft` | analiza dowolnej konfiguracji | `--format` |
| `POST /api/explain/{urządzenie}` | uzasadnienie oceny i strefy jednego urządzenia (`Analysis.explain`) | – |
| `GET /api/parameters?scenario=dom_rodzinny` | parametry dostępne w eksperymentach | `--sweep list` |
| `POST /api/sweep?format=json\|md\|csv` | przemiatanie jednego parametru | `--sweep PARAM [--values]` |
| `POST /api/sweep/summary?format=json\|md\|csv` | podsumowanie małych zaburzeń (bez `params` – wszystkie, dom_rodzinny ok. 45 s) | `--sweep all` / `--sweep a,b` |

`format=json` zwraca strukturę `engine.to_dict` (dla eksperymentów `sweep_to_dict` / `summary_to_dict`);
pozostałe formaty zwracają tekst identyczny z CLI (`text/markdown`, `text/csv`, `text/plain` dla nftables).

### Treść żądania analizy

```json
{
  "scenario": { "extends": "dom_rodzinny", "modify_devices": { "kamera_ogrod": { "remote": "vpn", "local": true } } },
  "lam": null, "networks": null, "prototype_compat": false,
  "verify": false, "sensitivity": false, "explain": false
}
```

- `scenario` ma format pliku scenariusza: pełny (`name`, `settings`, `rooms`, `devices`) albo wariant
  (`extends` = id scenariusza wbudowanego oraz `add_devices`, `remove_devices`, `modify_devices`, `rooms`, `settings`).
  `extends` przyjmuje tylko id z `GET /api/scenarios`; pól `rubric` i `archetypes` API nie przyjmuje –
  rubryka i archetypy pochodzą zawsze z `data/` (serwer nie czyta plików wskazanych w żądaniu).
- `lam`, `networks`, `prototype_compat` nadpisują ustawienia jak `--lam`, `--networks`, `--prototype-compat`.
- `verify` – weryfikacja pełnym przeszukaniem; `sensitivity` – wrażliwość na Z ± 1;
  `explain` – pole `explanations` z uzasadnieniami wszystkich urządzeń (tylko `format=json`).
- Pole ustawione na `null` oznacza wartość domyślną silnika (w `modify_devices` – wartość ze scenariusza bazowego).
- Żądanie `/api/sweep` dodaje `param`, `values` (lista, maks. 200; brak = domyślna siatka) i `refine`;
  `/api/sweep/summary` dodaje `params`.

### Błędy

| Kod | Kiedy | Treść |
|---|---|---|
| 422 | dane niezgodne z modelem (nieznany archetyp, pomieszczenie, poziom skali, liczba sieci, parametr…) | `{"detail": "Błędy w danych wejściowych", "errors": [...]}` – komunikaty silnika (`SchemaError`) |
| 422 | zła struktura żądania (typy, nieznane pola, `extends` razem z `devices`, zły `format`) | `{"detail": "Niepoprawna struktura żądania", "errors": ["ścieżka: komunikat", ...]}` |
| 404 | nieznany scenariusz wbudowany w ścieżce URL albo nieznane urządzenie w `/api/explain` | `{"detail": "..."}` |

## Uwagi do interpretacji wyników

Wartości oznaczone w rubryce jako ZAŁOŻENIE (`/api/rubric`: pole `assumption`) nie są skalibrowane (docs/model.md §9).
Strefy S1/S2/S3 to grupy izolacji, nie ranking zaufania (docs/model.md §9.4) – GUI nie powinno ich tak przedstawiać
(frontend używa dla nich kolorów kategorialnych, nie skali „zielony–czerwony” – `docs/frontend.md`).
