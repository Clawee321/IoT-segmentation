# Model segmentacji sieci domowej

Opis tego, co liczy silnik (`src/engine`). Źródła i stan ich weryfikacji: `docs/sources.md`.
Elementy bez źródła są oznaczone jako **ZAŁOŻENIE**.

## 1. Sytuacja, którą model opisuje

W domu są dwa rodzaje sprzętu: urządzenia domowników (komputery, telefony, NAS z danymi) i urządzenia
IoT. Router ma sieć dla domowników i od zera do trzech sieci IoT (VLAN-y), a między nimi zaporę.

Model zakłada, że jedno urządzenie IoT zostaje przejęte – przez podatność, hasło domyślne albo konto
w chmurze producenta – i pyta, dokąd napastnik dojdzie z niego **w sieci lokalnej**. Podział sieci ma:

1. odciąć urządzenia słabe od sieci domowników i od urządzeń krytycznych,
2. zachować funkcje, których domownicy używają (np. zapis nagrań z kamery na NAS).

Oba cele są ze sobą w konflikcie, więc wynik zawsze pokazuje oba: co podział chroni i co blokuje.

## 2. Trzy pytania o urządzenie

### 2.1. Czy spełnia minimum bezpieczeństwa? (zaufanie)

Cztery wymagania obowiązkowe (status M w tab. B.1) normy ETSI EN 303 645 V3.1.3:

| Wymaganie | Provision | Treść (skrót) |
|---|---|---|
| hasła | 5.1-1 | hasła unikalne dla egzemplarza albo ustawione przez użytkownika |
| zgłaszanie podatności | 5.2-1 | producent publikuje politykę zgłaszania podatności (kontakt, terminy) |
| aktualizacje | 5.3-2, 5.3-13 | bezpieczny mechanizm aktualizacji i opublikowany okres wsparcia, który trwa |
| szyfrowanie | 5.5-1 | komunikacja z użyciem dobrych praktyk kryptograficznych |

Odpowiedź na każde pytanie: *tak*, *nie* albo *nie wiadomo*. **„Nie wiadomo” liczy się jak „nie”** –
zaufanie trzeba potwierdzić (deklaracją producenta, polityką na stronie, datą końca wsparcia).
Urządzenie jest **zaufane**, gdy spełnia wszystkie cztery wymagania.

Dlaczego te cztery: to wymagania, które da się sprawdzić bez laboratorium – w dokumentacji i na stronie
producenta – a ich brak jest bezpośrednią drogą przejęcia (hasło domyślne, niezałatana podatność, ruch
bez szyfrowania). Trzy z nich (hasła, zgłaszanie podatności, okres wsparcia) są w Wielkiej Brytanii
wymogiem prawnym (PSTI), a wszystkie mają odpowiedniki w wymaganiach zasadniczych CRA.
**ZAŁOŻENIE:** wybór tych czterech jako progu zaufania i ocena zero-jedynkowa (bez wag i punktów) – norma
nie definiuje progu zaufania, tylko listę wymagań.

**Hub i jego sieć Zigbee.** Urządzenie Zigbee rozmawia tylko z hubem, ale przejęte może zaatakować hub
przez radio (przypadek żarówki Philips Hue, CVE-2020-6007: od żarówki do mostka, a z mostka do sieci IP).
Dlatego hub jest zaufany tylko wtedy, gdy minimum spełniają on i **wszystkie** jego urządzenia Zigbee –
decyduje najsłabsze ogniwo.

### 2.2. Czy jest krytyczne? (skutek przejęcia)

Krytyczne jest urządzenie, którego przejęcie otwiera drzwi albo daje obraz lub dźwięk z domu. Lista typów
pochodzi z załącznika III CRA (produkty ważne, klasa I):

| Typ w katalogu | CRA, zał. III | Skutek przejęcia (tekst w interfejsie) |
|---|---|---|
| zamek, zamek Zigbee | pkt 17 – inteligentne zamki | otwiera drzwi |
| kamera | pkt 17 – kamery bezpieczeństwa | obraz z domu lub jego otoczenia |
| niania elektroniczna | pkt 17 – systemy monitorowania dzieci | obraz i dźwięk z pokoju dziecka |
| alarm | pkt 17 – systemy alarmowe | uzbraja i rozbraja alarm |
| głośnik z asystentem | pkt 16 – asystenci głosowi | mikrofon w pomieszczeniu |

Typ daje wartość domyślną; użytkownik może ją zmienić dla konkretnego urządzenia. Hub, który steruje
urządzeniem krytycznym (np. zamkiem Zigbee), też jest krytyczny.
**ZAŁOŻENIE:** CRA klasyfikuje produkty według ryzyka dla procedury oceny zgodności, nie dla segmentacji –
model używa tej listy jako przybliżenia skutku przejęcia.

### 2.3. Czego potrzebuje? (połączenia)

- **internet**: brak / tylko usługi producenta / dowolny,
- **sterowanie z sieci domowników** (aplikacja w sieci lokalnej, przesyłanie obrazu): tak / nie,
- **połączenia lokalne**: do którego urządzenia, po co i na jakim porcie (np. kamera → NAS, „zapis nagrań”, tcp/445).

Wartości domyślne pochodzą z typu urządzenia (`src/engine/catalog.ts`). Urządzenia Zigbee nie mają
własnych połączeń IP.

## 3. Strefy

| Strefa | Poziom ochrony | Co w niej jest |
|---|---|---|
| Domownicy | 3 | komputery, telefony i dane domowników |
| Krytyczne | 2 | zaufane urządzenia krytyczne |
| IoT | 1 | pozostałe zaufane urządzenia |
| Niezaufane | 0 | urządzenia bez minimum bezpieczeństwa |

Poziom ochrony wyznacza kierunek: opisane połączenie z sieci o wyższym poziomie do niższej jest dozwolone,
w odwrotną stronę – co najwyżej jako wąskie przejście (§6). Połączeń nieopisanych zapora nie przepuszcza.

## 4. Reguły przydziału

Reguły sprawdza się po kolei; decyduje pierwsza pasująca.

| Nr | Warunek | Strefa |
|---|---|---|
| 1 | urządzenie domowników | Domownicy |
| 2 | urządzenie Zigbee | strefa jego huba |
| 3 | brak minimum bezpieczeństwa | Niezaufane |
| 4 | urządzenie krytyczne | Krytyczne |
| 5 | pozostałe | IoT |

Kolejność ma znaczenie:

- **Reguła 2 przed 3**: urządzenie Zigbee nie ma adresu IP, więc nie da się go umieścić w innej sieci niż
  hub. Jego słabość przenosi się na hub (§2.1), a reguła 3 działa już na hubie.
- **Reguła 3 przed 4**: niezaufana kamera w strefie Krytyczne byłaby furtką do zaufanego zamka. Strefa
  Niezaufane chroni resztę domu przed nią, ale nie chroni jej samej – dlatego takie urządzenie dostaje
  zalecenie wymiany (§8).

Każdy przydział ma jednozdaniowe uzasadnienie (np. „Nie spełnia minimum bezpieczeństwa: brak aktualizacji
bezpieczeństwa.”, „Steruje krytycznym urządzeniem „Zamek drzwi wejściowych”: otwiera drzwi.”).

## 5. Sieci routera

Strefy trafiają do sieci routera według liczby sieci IoT, którą router obsługuje:

| Sieci IoT | Sieci | Co jest łączone |
|---|---|---|
| 3 | Domownicy · Krytyczne · IoT · Niezaufane | nic |
| 2 | Domownicy · Krytyczne + IoT · Niezaufane | Krytyczne z IoT |
| 1 | Domownicy · Krytyczne + IoT + Niezaufane | wszystkie strefy IoT |
| 0 | jedna sieć płaska | wszystko |

Przy mniejszej liczbie sieci łączy się najpierw strefy najbliższe sobie (Krytyczne i IoT – obie zaufane),
a sieć domowników zostaje osobno najdłużej, bo jej oddzielenie daje najwięcej. Wariant z jedną siecią
IoT odpowiada sieci dla gości z routera operatora. Sieć płaska jest punktem odniesienia dla miar (§7).
VLAN = 10, 20, 30, 40 w kolejności sieci. Poziom ochrony sieci łączonej = najniższy poziom jej stref.

**Izolacja klientów.** Jeśli router ją obsługuje, działa w każdej sieci IoT, w której jest urządzenie
niezaufane z adresem IP: urządzenia w tej sieci nie łączą się ze sobą, tylko z routerem. Podstawa:
definicja *isolable* w EN 303 645 (umieszczenie w wydzielonym środowisku z innymi urządzeniami tylko wtedy,
gdy da się zapewnić ich integralność) i provision 5.3-15A (urządzenie bez aktualizacji powinno dać się
odizolować). Ceną izolacji są utracone połączenia wewnątrz tej sieci.

## 6. Połączenia

Każde połączenie ma jeden z trzech wyników: **dozwolone**, **przejście** (wyjątek w zaporze dla jednej
pary urządzeń i jednego portu) albo **zablokowane** (funkcja przestaje działać).

**Połączenie lokalne** (urządzenie IoT → inne urządzenie w domu) – pierwsza pasująca reguła:

1. ta sama sieć: dozwolone; zablokowane, gdy działa w niej izolacja klientów,
2. do sieci o niższym poziomie ochrony: dozwolone,
3. od urządzenia niezaufanego do sieci o wyższym poziomie: zablokowane,
4. w sieci nadawcy są urządzenia niezaufane bez izolacji klientów: zablokowane – przejście otworzyłoby drogę
   także im (mogą przejąć nadawcę albo podszyć się pod jego adres),
5. w pozostałych przypadkach: przejście – tylko ta para urządzeń i ten port.

**Internet**: dozwolony według potrzeby – lista adresów usług producenta albo dowolny ruch (wzorzec MUD,
RFC 8520). Urządzenie bez potrzeby internetu nie dostaje go wcale.

**Sterowanie z sieci domowników**: dozwolone – połączenie inicjuje sieć bardziej chroniona, a zapora
z kontrolą stanu przepuszcza tylko odpowiedzi.

Wszystko inne zapora odrzuca (domyślne „deny”).

## 7. Miary

**Zasięg** urządzenia to urządzenia z adresem IP, z którymi może ono samo nawiązać połączenie: wszystkie
w tej samej sieci (chyba że działa izolacja klientów) oraz cele połączeń dozwolonych i przejść.
Urządzenie Zigbee sięga tylko do swojego huba. **ZAŁOŻENIE** (pesymistyczne): wewnątrz sieci bez izolacji
każde urządzenie może połączyć się z każdym – router nie filtruje ruchu w obrębie VLAN-u.

Trzy miary, liczone dla urządzeń IoT z adresem IP (z hubami):

| Miara | Co liczy |
|---|---|
| dostęp do urządzeń krytycznych | ile urządzeń ma w zasięgu **inne** urządzenie krytyczne (w tym ile z nich jest niezaufanych) |
| dostęp do sieci domowników | ile urządzeń ma w zasięgu urządzenie domowników (w tym ile niezaufanych) |
| utracone funkcje | ile połączeń lokalnych jest zablokowanych |

Dwie pierwsze miary porównuje się z siecią płaską tego samego domu.

Własności pilnowane przez testy (`tests/engine.test.ts`) dla wszystkich domów i ustawień routera:

- podział nigdy nie zwiększa dostępu względem sieci płaskiej,
- przy co najmniej jednej sieci IoT żadne urządzenie niezaufane nie sięga sieci domowników,
- przy izolacji klientów żadne urządzenie niezaufane nie sięga urządzenia krytycznego,
- przejście nie wychodzi z urządzenia, do którego sięga urządzenie niezaufane,
- każde niezaufane urządzenie z adresem IP jest w strefie Niezaufane.

## 8. Zalecenia

Silnik generuje zalecenia z wyniku, nie z osobnej bazy:

- **urządzenie krytyczne bez minimum** – do wymiany albo sprawdzenia u producenta (podział go nie chroni),
- **najsłabsze ogniwo huba** – które urządzenie Zigbee przenosi hub do strefy Niezaufane i dokąd trafiłby
  hub po jego wymianie (model liczony ponownie z poprawionym urządzeniem),
- **utracona funkcja** – co ją przywróci: spełnienie minimum przez nadawcę, osobna sieć dla urządzeń
  niezaufanych albo izolacja klientów,
- **inne ustawienie routera** – izolacja klientów albo trzy sieci IoT, jeśli dają lepszy wynik: mniejszy
  dostęp urządzeń niezaufanych wystarcza; przy równym – żadna miara nie może być gorsza, a jedna musi być
  lepsza. Dla sieci płaskiej porównanie jest pokazywane zawsze,
- **urządzenia niezaufane tylko z braku informacji** – brakujące odpowiedzi podaje producent.

## 9. Eksport

- **nftables** – szkic konfiguracji zapory: zbiory adresów urządzeń, łańcuch `forward` z polityką `drop`,
  odpowiedzi na połączenia nawiązane, internet dla sieci domowników, sterowanie z sieci domowników,
  przejścia z portem, internet dla każdego urządzenia (adresy usług producenta – do uzupełnienia) oraz lista
  zablokowanych połączeń w komentarzach. Szkic wymaga uzupełnienia adresów i nazw interfejsów.
- **Markdown** – sieci, urządzenia z uzasadnieniem, połączenia, efekt, zalecenia.

## 10. Scenariusze

Każdy dom pokazuje inny problem. Liczby: sieć płaska → plan (w nawiasie urządzenia niezaufane).

| Dom | Router | Problem | Dostęp do krytycznych | Dostęp do domowników | Utracone |
|---|---|---|---|---|---|
| Dom rodzinny (21 urządzeń) | 3 sieci IoT, izolacja | kamery zapisują na NAS (przejścia), telewizor bez wsparcia traci dostęp do NAS, tania niania bez minimum | 13 (5) → 5 (0) | 13 (5) → 2 (0) | 1 |
| Kawalerka (9) | 1 sieć IoT, izolacja | jedna sieć jak dla gości: izolacja chroni, ale blokuje telewizor → głośnik | 7 (4) → 0 | 7 (4) → 0 | 1 |
| Mieszkanie z siecią Zigbee (16) | 2 sieci IoT, izolacja | stary czujnik bez aktualizacji przenosi hub z zamkiem do strefy Niezaufane | 6 (1) → 5 (0) | 6 (1) → 0 | 1 |

Ten sam dom przy innych ustawieniach routera (dom rodzinny):

| Sieci IoT | Izolacja | Dostęp do krytycznych | Dostęp do domowników | Utracone |
|---|---|---|---|---|
| 0 | – | 13 (5) | 13 (5) | 0 |
| 1 | nie | 13 (5) | 0 | 3 |
| 1 | tak | 0 | 2 | 2 |
| 2 | tak | 8 | 2 | 1 |
| 3 | nie | 9 (4) | 2 | 1 |
| 3 | tak | 5 | 2 | 1 |

Jedna sieć IoT bez izolacji odcina sieć domowników, ale przez niezaufane urządzenia w tej samej sieci kamery
tracą zapis na NAS. Izolacja przywraca przejścia kamer i zeruje dostęp do urządzeń krytycznych, za to
blokuje wspólne odtwarzanie głośników. Trzy sieci zachowują głośniki – w zamian urządzenia krytyczne widzą
się nawzajem (5).

Wartości liczbowe scenariuszy pilnują testy; zmiana wyniku wymaga aktualizacji tej sekcji.

## 11. Ograniczenia

- Model ocenia drogę **w sieci lokalnej**. Nie ocenia ataku przez chmurę producenta (konto, aplikacja),
  przez radio poza Zigbee ani ataków na samo Wi-Fi.
- Odpowiedzi o minimum opisują egzemplarz w domu; model ich nie weryfikuje. Testy zgodności opisuje
  ETSI TS 103 701.
- Odkrywanie usług (mDNS, SSDP) nie przechodzi między VLAN-ami. Sterowanie z sieci domowników może wymagać
  przekaźnika mDNS na routerze – model zakłada, że połączenie jest możliwe.
- Router musi obsługiwać VLAN-y i zaporę między nimi; wiele routerów konsumenckich ma tylko sieć gościnną
  (wariant z jedną siecią IoT).
- Miary liczą urządzenia, nie prawdopodobieństwo ani skutki ataku.
- Szkic nftables to punkt wyjścia, nie gotowa konfiguracja.

## 12. Poprzednie wersje

Wersja 1 (Python: punktacja Z/K, reguły R0–R7 i F1–F7, interfejs nad API) jest w historii git
(ostatni stan: commit `6cc2473`); starszy model optymalizacyjny – tag `v1-pelny-model`. Wersja 2 zastąpiła
punktację trzema pytaniami, a solver i wagi – pięcioma regułami.
