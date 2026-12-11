# Frontend (etap 4, wersja React)

Interfejs w przeglądarce nad API (`docs/api.md`): **React 19 + TypeScript + Vite + Tailwind CSS 4**, ikony `lucide-react`.
Źródła w `frontend/`, zbudowany interfejs w `app/static/` (serwuje go ten sam serwer co API, pod `/ui/`).
Zbudowane pliki są w repozytorium, więc do samego uruchomienia Node nie jest potrzebny:

```
.venv\Scripts\python.exe -m app            →  http://127.0.0.1:8000/  (przekierowanie na /ui/)
```

Wcześniejszy interfejs (czysty JS w jednym pliku, układ wzorowany na prototypie) został zastąpiony – nowy ma inny podział
na strony i nie odwzorowuje prototypu. Prototyp (`prototype/`) zostaje tylko jako punkt odniesienia dla wyników silnika.

## Praca nad frontendem (wymaga Node ≥ 20)

```
cd frontend
npm install                 # zależności (node_modules/ – poza repozytorium)
npm run dev                 # http://127.0.0.1:5173/ui/ – przeładowanie na żywo; /api przekazywane do python -m app (port 8000)
npm run build               # sprawdzenie typów (tsc) + budowa do app/static/ (czyści katalog)
npm test                    # testy jednostkowe funkcji pomocniczych (vitest)
```

Po zmianie źródeł trzeba uruchomić `npm run build` i zatwierdzić zmienione pliki `app/static/` razem ze źródłami.

## Zasada: frontend bez logiki modelu

Przeglądarka przechowuje i edytuje tylko **konfigurację domu** – scenariusz w formacie pliku YAML
(`name`, `settings`, `rooms`, `devices`), pobrany z `GET /api/scenarios/{id}`. Po każdej zmianie wysyła go w całości do
`POST /api/analyze` (`explain: true`) i wyświetla odpowiedź. Każda liczba, strefa, przepływ, wyjątek i uzasadnienie
pochodzi z silnika; frontend nie zawiera wzorów ani współczynników (opisy wzorów są składane z wartości `GET /api/rubric`).

Dlatego zmiana modelu (wzorów, wag, rubryki) nie wymaga zmian we frontendzie. Zmiana **struktury odpowiedzi API**
wymaga – pilnuje tego `tests/test_frontend.py`:

- `frontend/src/api/types.ts` to kontrakt: każde pole wymagane (bez `?`) każdego interfejsu musi występować
  w prawdziwej odpowiedzi API, a każdy interfejs musi być sprawdzony w teście (nowy interfejs → nowa próbka w teście);
- wszystkie wywołania API są w `frontend/src/api/client.ts`, a każda użyta ścieżka `/api/...` musi istnieć w API;
- wartości wyliczeniowe (statusy przepływów, proweniencja, dostęp zdalny) w `types.ts` muszą pokrywać wartości z API;
- zbudowany `index.html` odwołuje się do istniejących plików `/ui/assets/` i nie ładuje niczego z sieci (CDN).

## Struktura źródeł

| Plik | Rola |
|---|---|
| `src/api/types.ts`, `src/api/client.ts` | typy odpowiedzi (kontrakt) i jedyne miejsce wywołań API |
| `src/state/store.ts` | stan: konfiguracja, historia „Cofnij” (50 kroków), wariant A, wynik analizy (żądanie z opóźnieniem 200 ms, przerywane przy kolejnej zmianie), eksperymenty, `localStorage` |
| `src/state/route.ts` | adres widoku w `#` (bez serwera routingu) |
| `src/components/` | komponenty bazowe (`ui.tsx`), pojęcia frameworku – strefa, proweniencja, polityka (`domain.tsx`), wykresy (`charts.tsx`) |
| `src/views/` | strony i panel urządzenia |
| `src/lib/` | formatowanie liczb po polsku, parser wartości przemiatania (+ testy vitest) |

## Strony

| Strona | Zawartość | API |
|---|---|---|
| Przegląd | wniosek w jednym zdaniu; 5 wskaźników (ryzyko, wyjątki, droga do Rdzenia, promień rażenia, J) z objaśnieniami i różnicą względem wariantu A; przydział do stref (kolumny stref z polityką ruchu i urządzeniami); wykres R efekt. płaska sieć → po segmentacji; metoda, weryfikacja pełnym przeszukaniem i wrażliwość ±1 na żądanie; ostrzeżenia silnika | `/api/analyze` (`verify`, `sensitivity`) |
| Urządzenia | tabela (Z, K, E, R efekt. płasko → po, wyjątki, pewność, Δ wzgl. A, wrażliwość ±1) albo plan domu (pomieszczenia); wyszukiwanie i filtr strefy; dodawanie urządzenia; „Jak czytać kolumny” | `/api/analyze` |
| Przepływy i reguły | wyjątki od polityk; polityka stref (macierz) ze zwiniętym źródłem; przepływy według stref ze statusem; eksport raportu (md), tabeli (csv), wyniku (json) i reguł nftables z podglądem | `/api/analyze?format=…` |
| Wrażliwość | przemiatanie jednego parametru (wykres J z przedziałem stabilnym, progami i podpowiedzią; progi; tabela punktów); podsumowanie wszystkich parametrów (wiersz → przemiatanie) | `/api/parameters`, `/api/sweep`, `/api/sweep/summary` |
| Model oceny | kryteria osi Z z poziomami i źródłami; wzory, współczynniki i opcje silnika; punkty K; strefy; archetypy z proweniencją i uzasadnieniami atrybutów | `/api/rubric`, `/api/archetypes` |
| Scenariusz | scenariusze wbudowane (wczytanie, przywrócenie oryginału); nazwa i pomieszczenia (zmiana nazwy, dodawanie, usuwanie pustych); eksport i import pliku | `/api/scenarios`, `/api/scenarios/{id}`, `/api/analyze` |

**Panel urządzenia** (otwierany z każdej strony kliknięciem urządzenia; adres `#/strona/urządzenie`):
- *Dlaczego ta strefa* – uzasadnienie w 4 krokach: wybór strefy (porównanie stref możliwych: ryzyko łączne, wyjątki, J;
  blokada S1; dziedziczenie strefy huba przez Zigbee), zaufanie Z (kryteria z poziomem, proweniencją, punktami i wagą;
  po rozwinięciu źródło i uzasadnienie), ryzyko efektywne (K, E, R, I z osiągalnymi urządzeniami i drogami do Rdzenia),
  przepływy ze statusem;
- *Konfiguracja* – archetyp, pomieszczenie, dostęp zdalny, sterowanie lokalne, NAS, stan egzemplarza
  (nadpisania = proweniencja `tested`), usunięcie.

**Panel boczny**: analizowany dom, nawigacja, ustawienia analizy (λ, liczba sieci IoT, „Zgodność z prototypem” = bez P1–P5,
jak `--prototype-compat`). **Pasek górny**: stan wyniku (aktualny / przeliczanie / odrzucony), wariant A, „Cofnij”.

- **Eksport scenariusza** zapisuje JSON – to też poprawny YAML, więc plik działa w CLI: `python -m engine plik.json`.
  Import przyjmuje pełny scenariusz (`rooms` + `devices`); plik z `extends` trzeba najpierw rozwinąć. Przed przyjęciem
  importu frontend sprawdza go silnikiem (komunikaty błędów z `SchemaError`).
- **Stan** (konfiguracja, wariant A, wybrany parametr przemiatania) zapisuje się w `localStorage` (klucz `iot-seg-ui-v2`).
- Błąd danych (422) wyświetla listę komunikatów silnika z przyciskiem „Cofnij”; poprzedni wynik zostaje wyszarzony.
- Wyniki przemiatania i podsumowania są oznaczane jako nieaktualne po zmianie konfiguracji.

## Prezentacja stref

Kolory S1/S2/S3 pochodzą z palety kategorialnej (niebieski, pomarańczowy, morski; Rdzeń – grafit, brak huba – szary),
sprawdzonej walidatorem palety (rozróżnialność przy zaburzeniach widzenia barw w jasnym i ciemnym motywie; szarości
Rdzenia i „brak huba” celowo neutralne). Celowo **nie** jest to „sygnalizacja świetlna” zielony–żółty–czerwony: strefy to
grupy izolacji z różną polityką ruchu, a nie ranking zaufania (`docs/model.md` §9.4, wniosek W5). Kod i nazwa strefy są
zawsze podane tekstem obok koloru. Motyw jasny/ciemny – według ustawień systemu.

## Testy

- `tests/test_frontend.py` (pytest) – serwowanie `/ui/`, ścieżki API, kontrakt `types.ts` ↔ odpowiedzi API, wartości
  wyliczeniowe, edycja kamery w ogrodzie (VPN + lokalnie) = wariant `extends: dom_rodzinny` z `modify_devices`.
- `frontend/src/lib/lib.test.ts` (vitest) – formatowanie liczb, odmiana, parser wartości przemiatania.
- Ręcznie w Chrome headless przez protokół DevTools (etap 4, na usuniętym później scenariuszu dom7 – po wymianie
  scenariuszy nie powtórzone): edycja kamery w panelu, wariant A
  i różnice, 3× „Cofnij” (powrót do wyniku bazowego), jedna sieć IoT, odrzucona konfiguracja, przemiatanie λ z podpowiedzią
  na wykresie, układ na telefonie (390 px, bez przewijania w poziomie).

## Ograniczenia

- Brak uwierzytelniania – jak API, serwer domyślnie nasłuchuje tylko lokalnie (`docs/api.md`).
- Rubryki i archetypów nie da się edytować w GUI (API ich nie przyjmuje); zmiana wymaga edycji `data/*.yaml`.
- Wrażliwość ±1 i podsumowanie parametrów są liczone na żądanie (kilka–kilkadziesiąt sekund); dla dużych domów
  (`dom_wielopokoleniowy`) analiza podstawowa trwa ułamek sekundy, wrażliwość kilka sekund.
- Zbudowane pliki w `app/static/` trzeba odświeżać ręcznie (`npm run build`) – test nie wykrywa przestarzałego buildu.
