# Interfejs (Streamlit)

Interfejs w przeglądarce do analizy konfiguracji domu: **Streamlit** (dodatek `[ui]`: `streamlit`, `pandas`), źródła w `ui/`.
Do 2026-12-11 interfejsem był frontend React + TypeScript nad API (`frontend/`, `app/static/`) – jest w historii git.

```
.venv\Scripts\python.exe -m pip install -e ".[ui]"      # albo ".[dev]" – razem z API i narzędziami testowymi
.venv\Scripts\python.exe -m ui                          →  http://127.0.0.1:8501/
.venv\Scripts\python.exe -m ui --server.port 8600       # inne opcje `streamlit run` przekazywane dalej
```

`python -m ui` uruchamia `streamlit run ui/streamlit_app.py` z domyślnymi `--server.address 127.0.0.1` (tylko lokalnie –
brak uwierzytelniania) i `--browser.gatherUsageStats false`; to samo ustawia `.streamlit/config.toml`. Node i działające
API nie są potrzebne.

## Zasada: interfejs bez logiki modelu

Interfejs przechowuje i edytuje tylko **konfigurację domu** – scenariusz w formacie pliku YAML (`name`, `settings`, `rooms`,
`devices`), wczytany przez `app.service.ScenarioStore` i `scenario_to_raw`. Po każdej zmianie buduje scenariusz silnikiem
(`ScenarioStore.build` – walidacja i rozwinięcie `extends`), uruchamia `analyze` i wyświetla `engine.Analysis`
(wynik jest zapamiętywany dla tej samej konfiguracji – silnik jest deterministyczny). Każda strefa, reguła,
uzasadnienie, przepływ i ścieżka ataku pochodzi z silnika; opisy reguł – z `engine.rules.RULES` i `engine.flows.FLOW_RULES`.
Interfejs korzysta z warstwy usług `app.service` (bez FastAPI), nie z API HTTP.

| Plik | Rola |
|---|---|
| `ui/streamlit_app.py` | strona: panel boczny, zakładki, stan sesji (konfiguracja, numer wersji edytorów, błędy) |
| `ui/diagram.py` | schemat sieci w języku DOT (Graphviz) z `Analysis` – bez Streamlit, testowany |
| `ui/tables.py` | tabele (pandas) i teksty z `Analysis`, konwersja tabel edytora → scenariusz – bez Streamlit, testowane |
| `ui/__main__.py` | uruchomienie `python -m ui` |

## Panel boczny

Scenariusz wbudowany (`scenarios/*.yaml`), liczba sieci IoT na routerze (1–3; reguła R7), informacja o zmianach
względem scenariusza wbudowanego i przycisk „Przywróć scenariusz”.

## Zakładki

| Zakładka | Zawartość |
|---|---|
| **Przegląd** | wniosek w jednym zdaniu (płaska sieć → segmentacja); 8 wskaźników: ścieżki ataku do cennych celów i słabe urządzenia z drogą do Rdzenia (ze zmianą względem płaskiej sieci), wyjątki, odrzucone przepływy, urządzenia IoT, słabe (z blokadą w podpowiedzi), cenne cele, dane wrażliwe do chmury; progi modelu (ZAŁOŻENIE); karty stref z polityką ruchu (chmura, aktualizacje, ruch z Rdzenia) i urządzeniami (⚠ słabe, ⛔ blokada, ★ cenny cel, reguła, Z); rekomendacje; ostrzeżenia silnika |
| **Schemat sieci** | rysunek schematyczny (niżej); wybór widoku, typów przepływów, urządzenia, ścieżek ataku i szczegółów etykiet; legenda; tekst DOT; po wyborze urządzenia – jego uzasadnienie |
| **Urządzenia** | tabela urządzeń (pomieszczenie, archetyp, strefa, reguła, Z jako pasek 0–10, K, stan, profil przepływów, uzasadnienie) z filtrem stref i „tylko słabe”; kliknięcie wiersza → uzasadnienie urządzenia |
| **Przepływy i ataki** | wyjątki i przepływy odrzucone (kierunek, port, reguła, powód); dane wrażliwe wychodzące z domu (szyfrowanie, F5); ścieżki ataku po segmentacji i w płaskiej sieci; opis reguł R0–R7 i F1–F7 |
| **Konfiguracja** | nazwa domu, tabela pomieszczeń i tabela urządzeń (archetyp, pomieszczenie, dostęp zdalny, sterowanie lokalne, NAS, nadpisania `kryterium=wartość` = proweniencja `tested`; bieżąca strefa) z dodawaniem i usuwaniem wierszy; „Przelicz” sprawdza konfigurację silnikiem – błędy są wyświetlane, a ostatni poprawny wynik zostaje; lista archetypów; pobranie scenariusza (YAML, działa w CLI) i wczytanie pliku YAML/JSON (także z `extends`) |
| **Eksport** | raport Markdown (z podglądem), szkic reguł nftables (do przeglądu, nietestowany na routerze), wynik JSON (`engine.to_dict`) |

**Uzasadnienie urządzenia** (Schemat sieci i Urządzenia, z `Analysis.explain`): strefa i reguła z jednozdaniowym
uzasadnieniem; Z (dla huba także Z najsłabszego ogniwa), K, stan; blokady, „blisko progu”, R7; kryteria osi Z
(wartość, wartość przyjęta do oceny, proweniencja, punkty, waga, blokada, źródło); przepływy z regułą F1–F7, statusem,
kategoriami danych i powodem; ścieżki ataku (kto osiąga cenny cel, co osiąga słabe urządzenie, droga do Rdzenia –
po segmentacji i w płaskiej sieci).

## Schemat sieci

`ui/diagram.py` buduje graf DOT; Streamlit rysuje go w przeglądarce (`st.graphviz_chart`, Graphviz w WebAssembly –
bez instalacji programu Graphviz).

- **Topologia**: Internet (chmury producentów) i serwery aktualizacji → router (punkt egzekwowania polityki stref) →
  ramki stref w stałej kolejności od lewej: C Rdzeń, S1, S2, S3 (tylko strefy dostępne przy danej liczbie sieci),
  X „brak huba”. Ramka ma kolor strefy, a etykieta – kod, nazwę i VLAN. Urządzenia Zigbee są w ramce „sieć Zigbee huba
  (radio, bez IP)” w strefie huba, połączonej z hubem jedną linią radiową (F1).
- **Urządzenie**: nazwa, archetyp, Z, K, reguła przydziału, ⚠ słabe / ⛔ blokada / ★ cenny cel; jasnoczerwone tło –
  prawdopodobny punkt wejścia (słabe urządzenie); NAS jako cylinder. Podpowiedź: uzasadnienie strefy.
- **Przepływy** (strzałka w kierunku przepływu; kolor i styl linii = status decyzji silnika): dozwolony (F6) – szara
  ciągła; warunkowy (F5) – bursztynowa przerywana; wyjątek (F4, F7) – fioletowa pogrubiona; odrzucony (F2, F3) – czerwona
  przerywana zakończona poprzeczką. Przepływy jednego typu z jednego urządzenia tworzą jedną strzałkę o najgorszym statusie.
  Ruch z Rdzenia (sterowanie, VPN, casting) wychodzi z ramki Rdzenia, zapis/odtwarzanie z NAS kończy się na NAS.
  **Przepływy do internetu** (chmura, aktualizacje) są łączone w jedną strzałkę na strefę z licznikiem urządzeń
  i niedozwolonymi decyzjami (np. „chmura ×6, F5 warunkowy”) – po wybraniu urządzenia rysowane są osobno.
  Domyślnie widoczne: chmura, ruch z Rdzenia, NAS (aktualizacje – do włączenia).
- **Ścieżki ataku**: czerwone przerywane strzałki słabe urządzenie → cenny cel w tej samej strefie i słabe
  urządzenie → Rdzeń (NAS albo ramka Rdzenia).
- **Płaska sieć**: punkt odniesienia – jedna ramka ze wszystkimi urządzeniami i ścieżki ataku bez segmentacji
  (bez decyzji przepływów, które dotyczą segmentacji).
- **Paleta stref** (S1 #257de0, S2 #f47230, S3 #00b894; Rdzeń grafit, brak huba szary) sprawdzona walidatorem palety
  kategorialnej (rozróżnialność także przy zaburzeniach widzenia barw); kontrast z tłem jest poniżej 3:1, więc kod
  i nazwa strefy są zawsze podane tekstem (w tabelach dodatkowo znacznik 🟦🟧🟩⬛⬜).

## Testy

`tests/test_ui.py`:
- schemat: każde urządzenie i każda strefa, przepływy (liczba i status) i ścieżki ataku równe wynikowi silnika – dla
  każdego scenariusza, płaskiej sieci i każdego wybranego urządzenia; ochrona Rdzenia w scenariuszu referencyjnym
  (TV → NAS odrzucony F2, kamera przy wejściu → NAS wyjątek F4); zbiorcze strzałki do internetu; determinizm;
- tabele: wiersz na urządzenie / wyjątek / odrzucony przepływ / dane wychodzące / ścieżkę ataku;
- edycja: tabele edytora ↔ scenariusz bez zmian dla każdego scenariusza; kamera w ogrodzie z VPN i sterowaniem lokalnym
  = wariant `extends: dom_rodzinny` z `modify_devices` (kamera → S2); puste wiersze i błędne nadpisania;
- aplikacja (Streamlit AppTest, bez przeglądarki): każdy scenariusz bez wyjątków, wskaźniki równe `Analysis.summary()`,
  zmiana liczby sieci IoT.

## Ograniczenia

- Brak uwierzytelniania – serwer domyślnie nasłuchuje tylko lokalnie.
- Rubryki i archetypów nie da się edytować w interfejsie; zmiana wymaga edycji `data/*.yaml`.
- Konfiguracja żyje w sesji przeglądarki – odświeżenie strony wraca do scenariusza wbudowanego; trwały zapis to
  „Pobierz scenariusz”.
- Układ schematu liczy Graphviz – przy wielu ścieżkach ataku (np. płaska sieć) linie mogą się krzyżować; pomaga wybór
  urządzenia albo wyłączenie ścieżek ataku.
