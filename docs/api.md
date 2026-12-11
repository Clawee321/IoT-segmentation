# API HTTP

Cienka warstwa FastAPI nad silnikiem (`app/`). API nie ma własnej logiki modelu: buduje scenariusz
(`merge_scenario` + `build_scenario`), wywołuje `analyze` i zwraca wynik funkcji eksportu (`to_dict`,
`to_markdown`, `to_nftables`). Testy (`tests/test_api.py`) sprawdzają, że odpowiedź API jest identyczna z wynikiem
silnika dla tego samego wejścia.

## Uruchomienie

```
.venv\Scripts\python.exe -m pip install -e ".[dev]"     # albo ".[api]" bez narzędzi testowych
.venv\Scripts\python.exe -m app [--host 127.0.0.1] [--port 8000] [--reload]
```

Dokumentacja interaktywna (OpenAPI): `http://127.0.0.1:8000/docs` (`/` przekierowuje na nią). Interfejs
graficzny to osobna aplikacja Streamlit (`python -m ui`, `docs/frontend.md`) – nie korzysta z API HTTP, tylko z `app.service`. Domyślnie serwer nasłuchuje tylko lokalnie; API nie ma uwierzytelniania
ani CORS – nie wystawiać go poza komputer bez dodatkowej warstwy.

## Punkty końcowe

| Metoda i ścieżka | Opis | Odpowiednik w CLI |
|---|---|---|
| `GET /api/health` | stan usługi | – |
| `GET /api/rubric` | kryteria oceny Z (z poziomami, wagami i źródłami), funkcje K z kategorią danych, kategorie danych, progi, reguły R0–R7 i F1–F7, strefy, sieci | – |
| `GET /api/archetypes` | archetypy z atrybutami i proweniencją | – |
| `GET /api/scenarios` | lista scenariuszy wbudowanych (`scenarios/*.yaml`) | – |
| `GET /api/scenarios/{id}` | definicja scenariusza po rozwinięciu `extends` (format żądania) + ostrzeżenia | – |
| `GET /api/scenarios/{id}/analysis?format=…&networks=…&explain=…` | analiza scenariusza wbudowanego | `python -m engine scenarios/{id}.yaml` |
| `POST /api/analyze?format=json\|md\|nft` | analiza dowolnej konfiguracji | `--format` |
| `POST /api/explain/{urządzenie}` | uzasadnienie oceny, strefy i ścieżek ataku jednego urządzenia (`Analysis.explain`) | – |

`format=json` zwraca strukturę `engine.to_dict`: `summary` (ścieżki ataku przed i po, wyjątki, odrzucone przepływy,
dane wrażliwe wychodzące z domu), `devices` (strefa, reguła, uzasadnienie, Z, K, słabe / cenny cel / blisko progu,
profil przepływów, przepływy ze statusem, regułą F1–F7, powodem i kategoriami danych), `exceptions` i `rejected`
(przepływy poza polityką: przyznane wyjątki i odrzucone), `data_out` (dane wrażliwe do chmury z poziomem szyfrowania),
`paths` (`flat`, `segmented`), `recommendations`, `warnings`. Pozostałe formaty zwracają tekst identyczny z CLI (`text/markdown`, `text/plain`).

### Treść żądania analizy

```json
{
  "scenario": { "extends": "dom_rodzinny", "modify_devices": { "tv": { "nas": false } } },
  "networks": null, "explain": false
}
```

- `scenario` ma format pliku scenariusza: pełny (`name`, `settings`, `rooms`, `devices`) albo wariant
  (`extends` = id scenariusza wbudowanego oraz `add_devices`, `remove_devices`, `modify_devices`, `rooms`, `settings`).
  `extends` przyjmuje tylko id z `GET /api/scenarios`; pól `rubric` i `archetypes` API nie przyjmuje –
  rubryka i archetypy pochodzą zawsze z `data/` (serwer nie czyta plików wskazanych w żądaniu).
- `networks` nadpisuje liczbę sieci IoT jak `--networks`.
- `explain` – pole `explanations` z uzasadnieniami wszystkich urządzeń (tylko `format=json`).
- Pole ustawione na `null` oznacza wartość domyślną silnika (w `modify_devices` – wartość ze scenariusza bazowego).

### Błędy

| Kod | Kiedy | Treść |
|---|---|---|
| 422 | dane niezgodne z modelem (nieznany archetyp, pomieszczenie, poziom skali, liczba sieci…) | `{"detail": "Błędy w danych wejściowych", "errors": [...]}` – komunikaty silnika (`SchemaError`) |
| 422 | zła struktura żądania (typy, nieznane pola, `extends` razem z `devices`, zły `format`) | `{"detail": "Niepoprawna struktura żądania", "errors": ["ścieżka: komunikat", ...]}` |
| 404 | nieznany scenariusz wbudowany w ścieżce URL albo nieznane urządzenie w `/api/explain` | `{"detail": "..."}` |

## Uwagi do interpretacji wyników

Wartości oznaczone w rubryce jako ZAŁOŻENIE (`/api/rubric`: pole `assumption`) nie są skalibrowane (`docs/model.md` §6).
Liczby ścieżek ataku służą do porównywania wariantów konfiguracji, a nie jako bezwzględna miara ryzyka.
