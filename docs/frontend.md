# Interfejs (React)

Interfejs w przeglądarce do analizy konfiguracji domu: **React 19 + TypeScript + Vite**, źródła w `frontend/`, wersja
zbudowana w `app/static/` – serwuje ją API pod `/`. Historia: do 2026-12-11 interfejs był w Streamlit (`ui/`), wcześniej
w React nad starym modelem – obie wersje są w historii git.

```
.venv\Scripts\python.exe -m app                         →  http://127.0.0.1:8000/   (interfejs; /docs – API)
```

Uruchomienie nie wymaga Node – zbudowany frontend jest w repozytorium (`app/static/`). Node (≥ 20) jest potrzebny tylko
do zmian w interfejsie:

```
cd frontend
npm install
npm run dev          # http://127.0.0.1:5173 – przeładowanie na żywo; /api przekierowane do python -m app (port 8000)
npm test             # testy jednostkowe (Vitest)
npm run build        # sprawdzenie typów + budowa do app/static/ (zbudowane pliki commitować razem ze źródłami)
```

## Zasada: interfejs bez logiki modelu

Interfejs przechowuje i edytuje tylko **konfigurację domu** – scenariusz w formacie pliku YAML (`name`, `settings`, `rooms`,
`devices`). Po każdej zmianie wysyła ją do API, które buduje scenariusz silnikiem (walidacja, rozwinięcie `extends`),
uruchamia `analyze` i zwraca wynik (`POST /api/view`). Każda strefa, reguła, uzasadnienie, przepływ, ścieżka ataku,
wniosek i kolor schematu pochodzi z serwera; frontend tylko je wyświetla. Schemat sieci (tekst DOT) buduje
`app/diagram.py` (`POST /api/diagram`), a przeglądarka rysuje go Graphvizem (WebAssembly, `@viz-js/viz`).
Opis punktów końcowych: `docs/api.md`.

| Plik | Rola |
|---|---|
| `src/App.tsx` | pasek górny (scenariusz, liczba sieci IoT, „Przywróć scenariusz”), zakładki, stan: konfiguracja i ostatni poprawny wynik |
| `src/state.ts` | trasa w adresie (`#/zakladka?d=urzadzenie`), kontekst aplikacji |
| `src/api.ts`, `src/types.ts` | klient API i typy odpowiedzi (`app.service.view_payload`) |
| `src/components/NetworkDiagram.tsx` | rysowanie DOT → SVG, przybliżanie, przesuwanie, kliknięcie urządzenia |
| `src/components/DeviceDrawer.tsx` | panel „Dlaczego ta strefa” (`Analysis.explain`) |
| `src/components/Legend.tsx`, `ui.tsx` | legenda schematu, wspólne elementy (znacznik strefy, status przepływu, tabela) |
| `src/views/*.tsx` | zakładki |
| `src/lib/config.ts` | wiersze edytora ↔ scenariusz, nadpisania „kryterium=wartość” |
| `src/lib/format.ts` | liczby po polsku i odmiana (jak `engine/fmt.py`) |

## Układ

- **Pasek górny**: scenariusz wbudowany (`scenarios/*.yaml`), liczba sieci IoT (1–3; reguła R7), informacja o zmianach
  względem scenariusza wbudowanego z przyciskiem „Przywróć scenariusz”, stan przeliczania.
- **Panel urządzenia** (po prawej; otwierany kliknięciem urządzenia w dowolnej zakładce, zamykany Esc): strefa i reguła
  z jednozdaniowym uzasadnieniem; Z (pasek z progiem; dla huba Z najsłabszego ogniwa), K z funkcjami, stan; blokady,
  „blisko progu”, R7; kryteria osi Z (wartość, wartość przyjęta do oceny, proweniencja, punkty, waga, blokada; źródło
  w podpowiedzi); przepływy z regułą F1–F7, statusem, kategoriami danych (wrażliwe wyróżnione) i powodem; ścieżki
  ataku (po segmentacji i w płaskiej sieci) z odnośnikami do urządzeń. Adres zawiera wybrane urządzenie – można go
  wysłać innej osobie.
- Błędna konfiguracja: komunikaty silnika nad zakładkami; wyświetlany jest ostatni poprawny wynik.

## Zakładki

| Zakładka | Zawartość |
|---|---|
| **Przegląd** | wniosek w jednym zdaniu (płaska sieć → segmentacja); 8 wskaźników (ścieżki ataku i słabe urządzenia z drogą do Rdzenia ze zmianą względem płaskiej sieci, wyjątki, odrzucone przepływy, urządzenia IoT, słabe, cenne cele, dane wrażliwe do chmury); progi modelu (ZAŁOŻENIE); karty stref z polityką ruchu i urządzeniami (reguła, Z, ⚠ słabe, ⛔ blokada, ★ cenny cel); rekomendacje; ostrzeżenia silnika |
| **Schemat sieci** | rysunek (niżej); widok po segmentacji / płaska sieć, typy przepływów, urządzenie, ścieżki ataku, szczegóły etykiet; legenda; pobranie rysunku (SVG); tekst DOT |
| **Urządzenia** | tabela (pomieszczenie, archetyp, strefa, reguła, Z z paskiem i progiem – dla huba „własne Z → Z najsłabszego ogniwa”, K, stan, profil przepływów, uzasadnienie); wyszukiwanie, filtr stref, „tylko słabe i zablokowane”; wiersz → panel urządzenia |
| **Przepływy i ataki** | wyjątki i odrzucone przepływy; dane wrażliwe wychodzące z domu (szyfrowanie, F5); ścieżki ataku po segmentacji i w płaskiej sieci; opis reguł R0–R7 i F1–F7 |
| **Konfiguracja** | nazwa domu, tabela pomieszczeń i urządzeń (archetyp, pomieszczenie, dostęp zdalny, sterowanie lokalne i NAS – dostępne dla archetypów, które je obsługują, nadpisania `kryterium=wartość` = proweniencja `tested`, bieżąca strefa) z dodawaniem i usuwaniem wierszy; „Przelicz” / „Cofnij zmiany”; lista kryteriów i poziomów do nadpisań; lista archetypów; pobranie scenariusza (YAML, działa w CLI) i wczytanie pliku YAML/JSON (także z `extends`) |
| **Eksport** | raport Markdown (z podglądem), szkic reguł nftables (do przeglądu, nietestowany na routerze), wynik JSON (`engine.to_dict`) |

## Schemat sieci

`app/diagram.py` buduje graf DOT z wyniku silnika; frontend rysuje go w przeglądarce. Rysunek jest ten sam co w
poprzednim interfejsie – zmieniła się tylko obsługa: przybliżanie kółkiem myszy i przyciskami, przesuwanie
przeciąganiem, dopasowanie do szerokości (najmniejsza skala 75% – czytelność etykiet ważniejsza niż cały rysunek
w oknie), kliknięcie urządzenia → panel urządzenia i rysowanie tylko jego przepływów, przesunięcie do wybranego
urządzenia, podpowiedzi Graphviz po najechaniu na urządzenie, strzałkę lub ramkę.

- **Topologia**: Internet (chmury producentów) i serwery aktualizacji → router (punkt egzekwowania polityki stref) →
  ramki stref w stałej kolejności od lewej: C Rdzeń, S1, S2, S3 (tylko strefy dostępne przy danej liczbie sieci),
  X „brak huba”. Ramka ma kolor strefy, a etykieta – kod, nazwę i VLAN. Urządzenia Zigbee są w ramce „sieć Zigbee huba
  (radio, bez IP)” w strefie huba, połączonej z hubem jedną linią radiową (F1).
- **Urządzenie**: nazwa, archetyp, Z, K, reguła przydziału, ⚠ słabe / ⛔ blokada / ★ cenny cel; jasnoczerwone tło –
  prawdopodobny punkt wejścia (słabe urządzenie); NAS jako cylinder. Podpowiedź: uzasadnienie strefy.
- **Przepływy** (strzałka w kierunku przepływu; kolor i styl linii = status decyzji silnika): dozwolony (F6) – szara
  ciągła; warunkowy (F5) – bursztynowa przerywana; wyjątek (F4, F7) – fioletowa pogrubiona; odrzucony (F2, F3) – czerwona
  przerywana zakończona poprzeczką. Przepływy jednego typu z jednego urządzenia tworzą jedną strzałkę o najgorszym statusie.
  Ruch z Rdzenia wychodzi z ramki Rdzenia, zapis/odtwarzanie z NAS kończy się na NAS. **Przepływy do internetu**
  (chmura, aktualizacje) są łączone w jedną strzałkę na strefę z licznikiem urządzeń i niedozwolonymi decyzjami
  (np. „chmura ×6, F5 warunkowy”) – po wybraniu urządzenia rysowane są osobno. Domyślnie widoczne: chmura, ruch
  z Rdzenia, NAS (aktualizacje – do włączenia).
- **Ścieżki ataku**: czerwone przerywane strzałki słabe urządzenie → cenny cel w tej samej strefie i słabe
  urządzenie → Rdzeń (NAS albo ramka Rdzenia).
- **Płaska sieć**: punkt odniesienia – jedna ramka ze wszystkimi urządzeniami i ścieżki ataku bez segmentacji.
- **Identyfikatory** dla frontendu: węzeł urządzenia `id="dev-<id>"`, ramka strefy `id="zone-<kod>"`.

## Czytelność

- Tekst `#111827` na jasnym tle, tekst pomocniczy `#4b5563` (kontrast > 7:1), bazowy rozmiar 15 px, liczby
  wyrównane do prawej cyframi o stałej szerokości.
- **Paleta stref** (S1 #257de0, S2 #f47230, S3 #00b894; Rdzeń grafit, brak huba szary; `app.diagram.palette()` – jedno
  źródło dla schematu, legendy i znaczników) sprawdzona walidatorem palety kategorialnej (rozróżnialność także przy
  zaburzeniach widzenia barw); kontrast z tłem jest poniżej 3:1, więc kod i nazwa strefy są zawsze podane tekstem.
- Status przepływu: kolor + nazwa statusu + reguła + styl ramki (ciągła, przerywana, kropkowana, pogrubiona – jak
  linia na schemacie). Oznaczenia urządzeń zawsze z tekstem (⚠ słabe, ⛔ blokada, ★ cenny cel).
- Kliknięcie, Esc, Tab: elementy interaktywne to przyciski i odnośniki z widocznym fokusem.

## Testy

- `tests/test_diagram.py`: każde urządzenie i każda strefa na schemacie, przepływy (liczba i status) i ścieżki ataku
  równe wynikowi silnika – dla każdego scenariusza, płaskiej sieci i każdego wybranego urządzenia; ochrona Rdzenia
  w scenariuszu referencyjnym (TV → NAS odrzucony F2, kamera przy wejściu → NAS wyjątek F4); zbiorcze strzałki do
  internetu; identyfikatory węzłów; paleta; determinizm.
- `tests/test_api.py`: `/api/view` = wynik silnika (podsumowanie, strefy, uzasadnienia, kolejność stref, scenariusz
  po rozwinięciu) dla każdego scenariusza; edycja kamery w ogrodzie (VPN + sterowanie lokalne) = wariant `extends`
  → S2; liczba sieci IoT; błędy walidacji; `/api/diagram` = `network_dot`; `/api/normalize`; frontend pod `/`.
- `frontend/src/lib/lib.test.ts` (Vitest): wiersze edytora ↔ scenariusz bez zmian, puste wiersze, błędne nadpisania,
  porównanie konfiguracji, formatowanie liczb i odmiana.

## Ograniczenia

- Brak uwierzytelniania – serwer domyślnie nasłuchuje tylko lokalnie.
- Rubryki i archetypów nie da się edytować w interfejsie; zmiana wymaga edycji `data/*.yaml`.
- Konfiguracja żyje w karcie przeglądarki – odświeżenie strony wraca do scenariusza wbudowanego; trwały zapis to
  „Pobierz scenariusz”.
- Układ schematu liczy Graphviz – przy wielu ścieżkach ataku (np. płaska sieć) linie mogą się krzyżować; pomaga wybór
  urządzenia albo wyłączenie ścieżek ataku.
- Graphviz w WebAssembly (~1,4 MB) jest ładowany przy pierwszym otwarciu schematu.
