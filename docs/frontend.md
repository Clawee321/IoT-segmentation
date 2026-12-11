# Frontend

Interfejs w przeglądarce nad API (`docs/api.md`): **React 19 + TypeScript + Vite + Tailwind CSS 4**, ikony `lucide-react`.
Źródła w `frontend/`, zbudowany interfejs w `app/static/` (serwuje go ten sam serwer co API, pod `/ui/`).
Zbudowane pliki są w repozytorium, więc do samego uruchomienia Node nie jest potrzebny:

```
.venv\Scripts\python.exe -m app            →  http://127.0.0.1:8000/  (przekierowanie na /ui/)
```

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
`POST /api/analyze` (`explain: true`) i wyświetla odpowiedź. Każda strefa, reguła, uzasadnienie, przepływ i ścieżka ataku
pochodzi z silnika; frontend nie zawiera reguł ani progów (opisy reguł pochodzą z `GET /api/rubric`).

Zmiana **struktury odpowiedzi API** wymaga zmian we frontendzie – pilnuje tego `tests/test_frontend.py`:

- `frontend/src/api/types.ts` to kontrakt: każde pole wymagane (bez `?`) każdego interfejsu musi występować
  w prawdziwej odpowiedzi API, a każdy interfejs musi być sprawdzony w teście (nowy interfejs → nowa próbka w teście);
- wszystkie wywołania API są w `frontend/src/api/client.ts`, a każda użyta ścieżka `/api/...` musi istnieć w API;
- wartości wyliczeniowe (statusy przepływów, proweniencja, dostęp zdalny, reguły R0–R7 i F1–F7) w `types.ts` muszą pokrywać
  wartości z API;
- zbudowany `index.html` odwołuje się do istniejących plików `/ui/assets/` i nie ładuje niczego z sieci (CDN).

## Struktura źródeł

| Plik | Rola |
|---|---|
| `src/api/types.ts`, `src/api/client.ts` | typy odpowiedzi (kontrakt) i jedyne miejsce wywołań API |
| `src/state/store.ts` | stan: konfiguracja, historia „Cofnij” (50 kroków), wynik analizy (żądanie z opóźnieniem 150 ms, przerywane przy kolejnej zmianie), `localStorage` |
| `src/state/route.ts` | adres widoku w `#` (`#/wynik`, `#/dom`, z urządzeniem: `#/wynik/kamera_wejscie`) |
| `src/components/` | komponenty bazowe (`ui.tsx`) i pojęcia frameworku – strefa, reguła, proweniencja, polityka (`domain.tsx`) |
| `src/views/` | dwa widoki i panel urządzenia |
| `src/lib/` | formatowanie liczb po polsku (+ testy vitest) |

## Widoki

| Widok | Zawartość |
|---|---|
| **Wynik** | wniosek w jednym zdaniu; 4 wskaźniki (ścieżki do cennych celów i droga do Rdzenia: płaska sieć → segmentacja, wyjątki, odrzucone i warunkowe przepływy, urządzenia słabe (z blokadą) / cenne); rekomendacje; kolumny stref z polityką ruchu i urządzeniami (kod reguły, „słabe” albo „blokada”, „blisko progu”, uzasadnienie w podpowiedzi); opis klasyfikacji i reguł R0–R7 i F1–F7; ścieżki ataku po segmentacji; wyjątki i odrzucone przepływy (reguła, status, powód w podpowiedzi); dane wrażliwe wychodzące z domu (kategorie, szyfrowanie); eksport raportu (md), reguł nftables (z podglądem) i wyniku (json); ostrzeżenia silnika |
| **Dom** | tabela urządzeń z szybką edycją (pomieszczenie, dostęp zdalny, NAS) i bieżącą strefą; dodawanie urządzenia; scenariusze wbudowane; nazwa i pomieszczenia; eksport i import pliku scenariusza |

**Panel urządzenia** (kliknięcie urządzenia w dowolnym widoku):
- *Dlaczego ta strefa* – 4 kroki: reguła przydziału z uzasadnieniem (blokady, najsłabsze ogniwo huba, R7, blisko progu), ocena Z
  (kryteria z poziomem, proweniencją, punktami i wagą; po rozwinięciu źródło), ścieżki ataku (kto osiąga urządzenie,
  jeśli jest cennym celem; co osiąga, jeśli jest słabe), przepływy danych (profil, każdy przepływ z regułą F1–F7,
  statusem, powodem i kategoriami danych; ostrzeżenie, gdy dane wrażliwe wychodzą do chmury);
- *Konfiguracja* – archetyp, pomieszczenie, dostęp zdalny, sterowanie lokalne, NAS, stan egzemplarza
  (nadpisania = proweniencja `tested`), usunięcie.

**Panel boczny**: analizowany dom, nawigacja, liczba sieci IoT na routerze. **Pasek górny**: stan wyniku, „Cofnij”.

- **Eksport scenariusza** zapisuje JSON – to też poprawny YAML, więc plik działa w CLI: `python -m engine plik.json`.
  Import przyjmuje pełny scenariusz (`rooms` + `devices`) i sprawdza go silnikiem przed wczytaniem.
- **Stan** (konfiguracja) zapisuje się w `localStorage` (klucz `iot-seg-ui-v3`).
- Błąd danych (422) wyświetla listę komunikatów silnika z przyciskiem „Cofnij”; poprzedni wynik zostaje wyszarzony.

## Prezentacja stref

Kolory S1/S2/S3 pochodzą z palety kategorialnej (niebieski, pomarańczowy, morski; Rdzeń – grafit, brak huba – szary),
sprawdzonej pod kątem rozróżnialności przy zaburzeniach widzenia barw. Kod i nazwa strefy są zawsze podane tekstem obok
koloru. Motyw jasny/ciemny – według ustawień systemu.

## Testy

- `tests/test_frontend.py` (pytest) – serwowanie `/ui/`, ścieżki API, kontrakt `types.ts` ↔ odpowiedzi API, wartości
  wyliczeniowe, edycja kamery w ogrodzie (VPN + lokalnie) = wariant `extends: dom_rodzinny` z `modify_devices` (kamera → S2).
- `frontend/src/lib/lib.test.ts` (vitest) – formatowanie liczb, odmiana, nazwa pliku.

## Ograniczenia

- Brak uwierzytelniania – jak API, serwer domyślnie nasłuchuje tylko lokalnie (`docs/api.md`).
- Rubryki i archetypów nie da się edytować w GUI (API ich nie przyjmuje); zmiana wymaga edycji `data/*.yaml`.
- Zbudowane pliki w `app/static/` trzeba odświeżać ręcznie (`npm run build`) – test nie wykrywa przestarzałego buildu.
