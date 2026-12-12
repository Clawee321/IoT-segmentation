# Segmentacja sieci domowej

Projekt z przedmiotu *Bezpieczeństwo systemów IoT*: metody i środki segmentacji urządzeń w sieci smart home.

Narzędzie dzieli urządzenia domu na strefy sieci, ustala, które połączenia między nimi przepuścić, i pokazuje
efekt: ile urządzeń po przejęciu dosięgnie urządzeń krytycznych i sieci domowników – w sieci płaskiej i po
podziale – oraz jakie funkcje podział blokuje.

## Model w skrócie

O każde urządzenie IoT model pyta o trzy rzeczy:

1. **Czy spełnia minimum bezpieczeństwa?** Cztery wymagania obowiązkowe ETSI EN 303 645: brak uniwersalnych
   haseł domyślnych (5.1-1), polityka zgłaszania podatności (5.2-1), aktualizacje w okresie wsparcia
   (5.3-2, 5.3-13), szyfrowana komunikacja (5.5-1). „Nie wiadomo” liczy się jak „nie”. Hub spełnia minimum
   tylko razem z całą swoją siecią Zigbee.
2. **Czy jest krytyczne?** Zamki, kamery, nianie elektroniczne, alarmy i asystenci głosowi – klasy z zał. III
   do Cyber Resilience Act. Hub sterujący takim urządzeniem też.
3. **Czego potrzebuje?** Internetu (wcale, tylko usług producenta, dowolnego), sterowania z sieci domowników,
   połączeń z innymi urządzeniami w domu.

Strefy przydziela pięć reguł, sprawdzanych po kolei:

| Nr | Warunek | Strefa |
|---|---|---|
| 1 | urządzenie domowników | Domownicy |
| 2 | urządzenie Zigbee | strefa jego huba |
| 3 | brak minimum bezpieczeństwa | Niezaufane |
| 4 | urządzenie krytyczne | Krytyczne |
| 5 | pozostałe | IoT |

Strefy trafiają do tylu sieci, ile ma router (przy mniejszej liczbie najpierw łączą się Krytyczne z IoT).
Sieć bardziej chroniona może łączyć się z mniej chronioną; w drugą stronę – tylko wąskie przejście dla
zaufanego urządzenia, do którego nie sięga żadne niezaufane. W sieci z urządzeniem niezaufanym działa
izolacja klientów. Pełny opis: [docs/model.md](docs/model.md), źródła: [docs/sources.md](docs/sources.md).

## Uruchomienie

Interfejs to jeden plik: **[app/index.html](app/index.html)** – otwiera się w przeglądarce bez serwera
i bez instalacji.

Do zmian w kodzie potrzebny jest Node ≥ 22.12:

```
npm install
npm run dev        # interfejs na http://localhost:5173
npm test           # testy silnika (Vitest)
npm run check      # kontrola typów
npm run build      # przebudowanie app/index.html
npm run report -- dom_rodzinny [--networks 0-3] [--no-isolation] [--format md|nft]
```

`npm run report` wypisuje plan w Markdown albo szkic reguł zapory nftables. Domy: `dom_rodzinny`,
`kawalerka`, `mieszkanie_zigbee`.

## Scenariusze

| Dom | Router | Co pokazuje |
|---|---|---|
| Dom rodzinny | 3 sieci IoT | kamery zapisują na NAS przez wąskie przejście; telewizor po końcu wsparcia traci dostęp do NAS; tania niania trafia do Niezaufanych |
| Kawalerka | 1 sieć IoT (jak dla gości) | izolacja klientów odcina urządzenia niezaufane, ale blokuje telewizor → głośnik |
| Mieszkanie z siecią Zigbee | 2 sieci IoT | jeden stary czujnik przenosi hub razem z zamkiem drzwi do strefy Niezaufane |

## Struktura

| Ścieżka | Zawartość |
|---|---|
| `src/engine/` | silnik: wymagania, katalog typów, strefy i reguły, analiza połączeń, miary, zalecenia, eksport |
| `src/data/homes.ts` | trzy domy z przykładami |
| `src/ui/` | interfejs (React) |
| `tests/` | testy silnika i scenariuszy |
| `scripts/report.ts` | raport w wierszu poleceń |
| `app/index.html` | zbudowany interfejs (commitowany) |
| `docs/` | opis modelu i źródeł |
| `sprawozdanie/` | sprawozdanie (LaTeX) |

Poprzednia wersja projektu (Python, punktacja Z/K, reguły R0–R7) jest w historii git – commit `6cc2473`.
