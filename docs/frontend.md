# Frontend (etap 4)

Interfejs w przeglądarce nad API (`docs/api.md`). Pliki statyczne w `app/static/` (`index.html`, `style.css`, `app.js`)
bez kroku budowania i bez zależności zewnętrznych (brak CDN, fontów sieciowych, Node). Serwuje je ten sam serwer co API.

```
.venv\Scripts\python.exe -m app            →  http://127.0.0.1:8000/  (przekierowanie na /ui/)
```

## Zasada: frontend bez logiki modelu

Przeglądarka przechowuje i edytuje tylko **konfigurację domu** – scenariusz w formacie pliku YAML
(`name`, `settings`, `rooms`, `devices`), pobrany z `GET /api/scenarios/{id}`. Po każdej zmianie wysyła go w całości do
`POST /api/analyze` (`explain: true`) i wyświetla odpowiedź. Każda liczba, strefa, przepływ, wyjątek i uzasadnienie
pochodzi z silnika; `app.js` nie zawiera wzorów ani współczynników (wzory na ekranie są składane z wartości
`GET /api/rubric`). Inaczej niż prototyp (`prototype/`), który liczył model w JavaScripcie.

Dlatego zmiana modelu (wzorów, wag, rubryki) nie wymaga zmian we frontendzie. Zmiana **struktury odpowiedzi API**
wymaga – pilnuje tego `tests/test_frontend.py` (lista pól odczytywanych przez frontend, ścieżki `/api/...` użyte w `app.js`,
przejście „definicja scenariusza → edycja → analiza” bez zmiany wyniku).

## Widoki

| Zakładka | Zawartość | API |
|---|---|---|
| Plan domu | pomieszczenia z urządzeniami w kolorach stref; edytor urządzenia (archetyp, pomieszczenie, dostęp zdalny, sterowanie lokalne, NAS, nadpisania stanu egzemplarza = proweniencja `tested`); dodawanie/usuwanie urządzeń i pomieszczeń; KPI; legenda stref z polityką ruchu; ostrzeżenia silnika | `/api/analyze` |
| Wyniki | KPI z różnicą względem wariantu A; wykres R efekt. płaska sieć → po segmentacji; tabela Z, K, E, R, I, R efekt.; uzasadnienie wybranego urządzenia (kryteria z proweniencją i źródłami, E, I, drogi do Rdzenia, przepływy, alternatywne strefy, blokada S1); weryfikacja pełnym przeszukaniem i wrażliwość ±1 na żądanie | `/api/analyze` (`verify`, `sensitivity`) |
| Przepływy i reguły | wyjątki przepływów; przepływy według stref ze statusem; polityka stref ze źródłem; eksport raportu (md), tabeli (csv), wyniku (json) i szkicu nftables | `/api/analyze?format=…` |
| Wrażliwość | przemiatanie jednego parametru (wykres J, przedział stabilny, progi zmiany przydziału, tabela punktów); podsumowanie wszystkich parametrów | `/api/parameters`, `/api/sweep`, `/api/sweep/summary` |
| Rubryka | kryteria osi Z z poziomami, punktami i źródłami; punkty K; współczynniki modelu; opcje silnika; oznaczenia ZAŁOŻENIE | `/api/rubric` |
| Archetypy | atrybuty archetypów z proweniencją i uzasadnieniem | `/api/archetypes` |

Nagłówek: wybór scenariusza wbudowanego, λ, liczba sieci IoT, „Zgodność z prototypem” (wyłącza P1–P5, jak
`--prototype-compat`), wariant A do porównań, „Cofnij” (50 kroków), eksport/import scenariusza.

- **Eksport scenariusza** zapisuje JSON – to też poprawny YAML, więc plik działa w CLI: `python -m engine plik.json`.
  Import przyjmuje pełny scenariusz (`rooms` + `devices`); plik z `extends` trzeba najpierw rozwinąć. Przed przyjęciem
  importu frontend sprawdza go silnikiem (komunikaty błędów z `SchemaError`).
- **Adres widoku**: `/ui/#zakładka` albo `/ui/#zakładka/urządzenie` (np. `#wyniki/kamera_wejscie`).
- **Stan** (konfiguracja, wariant A, zakładka) zapisuje się w `localStorage` przeglądarki; wczytanie scenariusza
  wbudowanego zastępuje konfigurację (z możliwością cofnięcia).
- Błąd danych (422) wyświetla listę komunikatów silnika; poprzedni wynik zostaje wyszarzony jako nieaktualny.

## Prezentacja stref

Kolory S1/S2/S3 pochodzą z palety kategorialnej (niebieski, pomarańczowy, morski; Rdzeń – grafit, brak huba – szary),
sprawdzonej walidatorem palety (rozróżnialność przy zaburzeniach widzenia barw, jasny i ciemny motyw).
Celowo **nie** jest to „sygnalizacja świetlna” zielony–żółty–czerwony: strefy to grupy izolacji z różną polityką ruchu,
a nie ranking zaufania (`docs/model.md` §9.4, wniosek W5). Kod strefy jest zawsze podany tekstem obok koloru.

## Testy

- `tests/test_frontend.py` – serwowanie `/ui/`, ścieżki API użyte w `app.js`, kontrakt pól odpowiedzi.
- Ręcznie/w przeglądarce: interakcje (edycja urządzenia, wariant A, Cofnij, przemiatanie, import z błędem, układ na
  telefonie) sprawdzone w Chrome headless przez protokół DevTools; edycja kamery w gabinecie (VPN + lokalnie + NAS)
  daje ten sam wynik co scenariusz `dom7_kamera_vpn` (J = 77,99).

## Ograniczenia

- Brak uwierzytelniania – jak API, serwer domyślnie nasłuchuje tylko lokalnie (`docs/api.md`).
- Rubryki i archetypów nie da się edytować w GUI (API ich nie przyjmuje); zmiana wymaga edycji `data/*.yaml`.
- Wrażliwość ±1 i podsumowanie parametrów są liczone na żądanie (kilka–kilkadziesiąt sekund); dla dużych domów
  (`duzy_dom`) analiza podstawowa trwa ok. 0,2 s, wrażliwość ok. 4 s.
