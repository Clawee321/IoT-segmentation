# Projekt: segmentacja sieci smart home (Bezpieczeństwo systemów IoT)

## Cel
Narzędzie, które dzieli urządzenia domu na strefy sieci, ustala dozwolone połączenia i pokazuje efekt podziału
względem sieci płaskiej. Mechanika ma być prosta do wyjaśnienia: trzy pytania o urządzenie, pięć reguł przydziału,
pięć reguł połączeń. Każdy przydział i każda decyzja o połączeniu ma jednozdaniowe uzasadnienie.
Pełny opis modelu: `docs/model.md`; źródła i stan weryfikacji: `docs/sources.md`.

## Zasady merytoryczne (ważniejsze niż kod)
- Kryterium bez źródła oznacz jako ZAŁOŻENIE (w `docs/model.md`).
- Nie wymyślaj podatności ani numerów punktów norm. Gdy nie wiesz – TODO w `docs/sources.md`.
- Urządzenia to typy (katalog `src/engine/catalog.ts`), nie konkretne produkty ani marki.
- „Nie wiadomo” liczy się jak „nie” – zaufanie trzeba potwierdzić.
- Zmiana modelu wymaga aktualizacji `docs/model.md` i testów; zmiana liczb scenariuszy – tabel w `docs/model.md` §10
  i testu „liczby z opisu modelu”.
- Nie przywracaj modelu z wersji 1 (punktacja Z/K, R0–R7, F1–F7 – commit `6cc2473`, tag `v1-pelny-model`) bez decyzji użytkownika.

## Model (szczegóły: `docs/model.md`)
- Minimum bezpieczeństwa: EN 303 645 V3.1.3, provisions M: 5.1-1 hasła, 5.2-1 zgłaszanie podatności, 5.3-2 + 5.3-13
  aktualizacje w okresie wsparcia, 5.5-1 szyfrowanie. Hub spełnia minimum tylko z całą swoją siecią Zigbee (CVE-2020-6007).
- Krytyczne: CRA zał. III klasa I pkt 16–17 (asystent głosowy, zamek, kamera, niania, alarm); hub sterujący krytycznym też.
- Reguły przydziału (pierwsza pasująca): 1 domownicy → Domownicy; 2 Zigbee → strefa huba; 3 brak minimum → Niezaufane;
  4 krytyczne → Krytyczne; 5 pozostałe → IoT.
- Sieci routera: 3 sieci IoT = każda strefa osobno; 2 = Krytyczne + IoT razem; 1 = wszystkie strefy IoT razem; 0 = sieć płaska.
  Izolacja klientów w każdej sieci IoT z niezaufanym urządzeniem IP (definicja „isolable”, 5.3-15A).
- Połączenia lokalne: ta sama sieć → dozwolone (izolacja → zablokowane); do sieci mniej chronionej → dozwolone;
  z niezaufanego w górę → zablokowane; w sieci nadawcy niezaufane bez izolacji → zablokowane; inaczej → przejście.
  Internet wg potrzeby (MUD), sterowanie z sieci domowników dozwolone, reszta – deny.
- Miary (urządzenia IoT z IP): dostęp do innego urządzenia krytycznego, dostęp do sieci domowników (w tym niezaufane),
  utracone funkcje; porównanie z siecią płaską. Zalecenia generowane z wyniku (`src/engine/plan.ts`).

## Stos i struktura
TypeScript bez backendu: czysty silnik + React 19, Vite 8, Vitest; Node ≥ 22.12 tylko do zmian w kodzie.
- `src/engine/` – silnik bez UI (`requirements.ts`, `catalog.ts`, `zones.ts`, `analyse.ts`, `plan.ts`, `export.ts`, `text.ts`)
- `src/data/homes.ts` – trzy domy: dom_rodzinny (przejścia do NAS, TV po końcu wsparcia), kawalerka (1 sieć IoT
  z izolacją), mieszkanie_zigbee (najsłabsze ogniwo huba)
- `src/ui/` – interfejs; liczy wyłącznie przez silnik, stan w adresie (`#dom=…&sieci=…&izolacja=…&u=…`)
- `tests/engine.test.ts` – reguły, połączenia, niezmienniki dla wszystkich domów i ustawień routera, scenariusze, eksport
- `scripts/report.ts` – raport CLI; `app/index.html` – zbudowany interfejs w jednym pliku (commitowany)
- `docs/` – model i źródła; `sprawozdanie/` – sprawozdanie LaTeX (szablon `weiiszablon.sty`)

## Polecenia
- `npm install`, `npm run dev` (http://localhost:5173), `npm test`, `npm run check`
- `npm run build` → `app/index.html` (jeden plik, otwierany bez serwera; commitować razem ze źródłami)
- `npm run report -- dom_rodzinny [--networks 0-3] [--no-isolation] [--format md|nft]`
- Sprawozdanie (w `sprawozdanie/`): `latexmk -pdf sprawozdanie.tex`
- Rys. 4.1 (`sprawozdanie/figures/interfejs.png`) to zrzut interfejsu: Chrome headless, okno 1440×1010, skala 1,5,
  `app/index.html#dom=dom_rodzinny&sieci=3&izolacja=1&u=kamera_ogrod`; po zmianie wyglądu wygenerować ponownie i przebudować PDF.

## Konwencje
- Silnik deterministyczny i bez zależności od UI; interfejs nie zawiera logiki modelu.
- Komunikaty, uzasadnienia i dokumentacja po polsku, identyfikatory w kodzie po angielsku.
- Interfejs: tylko istotne elementy, kolory stref stałe (Domownicy niebieski, Krytyczne bursztynowy, IoT zielony,
  Niezaufane czerwony; te same wartości w `styles.css` i `sprawozdanie.tex`), nazwa strefy zawsze tekstem.
  Wygląd aplikacji komercyjnej (pasek, karty, motyw jasny i ciemny); ikony typów urządzeń to własne SVG w
  `src/ui/icons.tsx` – nowy typ w katalogu wymaga ikony (pilnuje tego `npm run check`).
