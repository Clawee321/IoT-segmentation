# Źródła i ich weryfikacja

Stan weryfikacji: 2026-12-11. Każde odwołanie w tabelach sprawdzono z tekstem dokumentu wymienionego
w bibliografii, chyba że kolumna „Status” mówi inaczej. Wartości liczbowe modelu (wagi, punkty,
współczynniki) **nie** pochodzą z tych źródeł i pozostają ZAŁOŻENIEM (wrażliwość wyniku na nie: `docs/model.md` §9).

## 1. Bibliografia

| Skrót | Dokument | Status |
|---|---|---|
| EN 303 645 | ETSI EN 303 645 V3.1.3 (2024-09), *CYBER; Cyber Security for Consumer Internet of Things: Baseline Requirements*. Najnowsza wersja w katalogu publikacji ETSI (stan na 2026-12-11). | sprawdzone |
| EN 303 645 v2 | ETSI EN 303 645 V2.1.1 (2020-06) – wersja, z której prototyp wziął numery punktów. Tylko do porównania. | sprawdzone |
| TS 103 701 | ETSI TS 103 701 V2.1.1 (2025-05), *Conformance Assessment of Baseline Requirements* – grupy testów dla provisions EN 303 645 V3.1.3. | sprawdzone |
| TR 103 621 | ETSI TR 103 621 V2.1.1 (2025-07), *Guide to Cyber Security for Consumer Internet of Things* – przykłady wdrożeń dla każdej provision V3.1.3. | sprawdzone |
| RFC 8520 | E. Lear, R. Droms, D. Romascanu, *Manufacturer Usage Description Specification*, IETF RFC 8520 (03.2019). | sprawdzone |
| NIST SP 1800-15 | NIST SP 1800-15, *Securing Small-Business and Home IoT Devices: Mitigating Network-Based Attacks Using MUD*, wersja końcowa (05.2021), tomy A–D; cytowany tom B (*Approach, Architecture, and Security Characteristics*). | sprawdzone |
| CRA | Rozporządzenie Parlamentu Europejskiego i Rady (UE) 2024/2847 z 23.10.2024 (*Cyber Resilience Act*), tekst z Dz.U. L 2024/2847; stosowane od 11.12.2027, art. 14 od 11.09.2026 (art. 71). Do rozporządzenia opublikowano sprostowania – przed cytowaniem w raporcie sprawdzić wersję skonsolidowaną. | sprawdzone (tekst pierwotny) |
| Y.2060 | Recommendation ITU-T Y.2060 (06/2012), *Overview of the Internet of things*. | sprawdzone |
| IoTWF | IoT World Forum (Cisco), *The Internet of Things Reference Model*, White Paper, 04.06.2014, 12 s. Egzemplarz z adresu cdn.iotwf.com (kopia Wayback Machine z 2015) nosi oznaczenie „DRAFT – Controlled Distribution”. | sprawdzone (z zastrzeżeniem: wersja oznaczona jako robocza – w raporcie podać to w opisie bibliograficznym). Wcześniej użyte źródło wtórne (A. El Hakim, Orange, 2018) nie jest już potrzebne. |
| IoT-A ARM | M. Bauer, N. Bui, J. De Loof, C. Magerkurth, A. Nettsträter, J. Stefa, J.W. Walewski, *IoT Reference Model*, rozdz. 7 w: A. Bassi i in. (red.), *Enabling Things to Talk*, Springer 2013, s. 113–162, DOI 10.1007/978-3-642-40403-0_7 (open access, CC BY-NC). | sprawdzone (rozdz. 7; pozostałe rozdziały książki niesprawdzone). Uwaga: odsyłacze wewnątrz tekstu rozdziału mają błędną numerację („Sect. 7.1.x”) – cytować numery nagłówków (7.x). |

## 2. Kryteria osi Z ↔ EN 303 645 V3.1.3

Numery klauzul (§5.1, §5.2, §5.3, §5.5, §5.6, §5.9) są w V3.1.3 **takie same** jak w V2.1.1 – numery
z prototypu były poprawne na poziomie klauzul. Zmieniły się pojedyncze provisions (sekcja 3).
Kolumna M/R: status z tabeli B.1 normy (M – obowiązkowe, R – rekomendacja; C/F – warunkowe).

| Kryterium | Klauzula | Provisions użyte do zdefiniowania poziomów | M/R | Test (TS 103 701) | Przykłady (TR 103 621) | CRA |
|---|---|---|---|---|---|---|
| `cred` hasła | §5.1 No universal default passwords | 5.1-1, 5.1-2, 5.1-4 | M, M, M | grupy 5.1-1, 5.1-2, 5.1-4 | §6.1, §6.2, §6.4 | zał. I cz. I pkt 2 lit. b, d |
| `upd` aktualizacje | §5.3 Keep software updated | 5.3-1, 5.3-2, 5.3-4A, 5.3-4B, 5.3-10, 5.3-15A | R, M, R, R, M, R | grupy 5.3-1, 5.3-2, 5.3-4A, 5.3-4B, 5.3-9, 5.3-10 | §6.9, §6.10, §6.12A, §6.12B, §6.17, §6.18 | zał. I cz. I pkt 2 lit. c; cz. II pkt 7, 8 |
| `vuln` podatności | §5.2 Implement a means to manage reports of vulnerabilities | 5.2-1 | M | grupa 5.2-1 | §6.6 | zał. I cz. II pkt 5, 6; art. 14 |
| `enc` szyfrowanie | §5.5 Communicate securely; §5.8 Ensure that personal data is secure | 5.5-1, 5.5-7, 5.8-1, 5.8-2 | M, M, R, M | grupy 5.5-1, 5.5-7, 5.8-1, 5.8-2 | §6.29, §6.35, §6.48, §6.49 | zał. I cz. I pkt 2 lit. e, f |
| `surf` powierzchnia ataku | §5.6 Minimize exposed attack surfaces; §5.5 | 5.6-1, 5.6-2, 5.6-5, 5.5-4 | M, M, R, R | grupy 5.6-1, 5.6-2, 5.6-5, 5.5-4 | §6.32, §6.37, §6.38, §6.41 | zał. I cz. I pkt 2 lit. j |
| `res` działanie bez internetu | §5.9 Make systems resilient to outages | 5.9-1, 5.9-2 | R, R | grupy 5.9-1, 5.9-2 | §6.51, §6.52 | zał. I cz. I pkt 2 lit. h |

Przypisanie provisions do poziomów skali (pole `note` w `data/rubric.yaml`) jest **interpretacją
autorów** – norma nie definiuje poziomów 0–10. Status M/R może posłużyć przy kalibracji wag (analiza wrażliwości: wagi ±50% nie zmieniają przydziału scenariusza referencyjnego dom_rodzinny – `docs/model.md` §9.3, W1):
obecnie najniższą wagę (0,10) ma `res`, którego provisions są wyłącznie rekomendacjami (R).

Przydatne dla modelu fragmenty V3.1.3 (sprawdzone):

- **5.3-15A** „For devices that cannot have their software updated, the consumer IoT device should be isolable”
  oraz definicja *isolable* w §3.1 (możliwość odłączenia od sieci albo umieszczenia w wydzielonym środowisku) –
  bezpośrednie uzasadnienie strefy izolującej dla urządzeń bez aktualizacji.
- **5.8-2 NOTE** – strumień wideo z kamery domowej jako przykład *sensitive personal data*.
- **5.5-4 EXAMPLE 2** – Smart TV udostępniający media w sieci domowej bez uwierzytelnienia (DLNA).
- **5.3-2 EXAMPLE 4** – czujnik bateryjny z ograniczeniami zasobów może nie mieć bezpiecznego mechanizmu aktualizacji.
- **§5.1** (tekst objaśniający) – uniwersalne hasła domyślne jako źródło wielu problemów bezpieczeństwa IoT.
- **§5.2** (tekst objaśniający) – „In the IoT industry, CVD is currently not well-established”.

## 3. Zmiany V2.1.1 → V3.1.3 istotne dla projektu

| V2.1.1 | V3.1.3 | Wpływ |
|---|---|---|
| 5.3-4 „Automatic mechanisms should be used for software updates” | 5.3-4 **Void**; 5.3-4A (mechanizm konfigurowalny jako automatyczny), 5.3-4B (aktywacja przy inicjalizacji po zgodzie użytkownika) | poziom `upd: auto` odwołuje się do 5.3-4A/4B |
| 5.3-6 (automatyczne aktualizacje i powiadomienia włączone po inicjalizacji, konfigurowalne) | 5.3-6 **Void**; 5.3-6A, 5.3-6B (użytkownik może włączać/wyłączać) | nieużywane w modelu |
| 5.3-15 „constrained devices … should be isolable and hardware replaceable” | 5.3-15 **Void**; 5.3-15A (isolable), 5.3-15B (wymienialny sprzęt); bez ograniczenia do *constrained devices* | uzasadnienie izolacji dotyczy każdego urządzenia bez aktualizacji |
| 5.3-2, 5.1-5: wyjątek dla *constrained device* | wyjątek tylko przy ograniczeniu zasobów wynikającym z zastosowania (5.3-2 NOTE 4: nie z powodów ekonomicznych) | brak aktualizacji w tanim urządzeniu nie jest usprawiedliwiony normą |
| 5.6-4 (interfejs debug wyłączony programowo) | 5.6-4 **Void**; 5.6-4A, 5.6-4B | nieużywane w modelu |
| 5.13-1 | 5.13-1 **Void**; 5.13-1A, 5.13-1B | nieużywane w modelu |

Test `tests/test_schema.py::test_criteria_sources_cite_verified_v313` pilnuje, żeby rubryka nie cytowała
provisions oznaczonych w V3.1.3 jako *Void*.

## 4. Polityka stref i przepływy ↔ RFC 8520, NIST SP 1800-15

Domyślne „deny” i lista dozwolonych przepływów dla strefy to wzorzec MUD. Przypisanie typów
przepływów do stref S1–S3 jest ZAŁOŻENIEM projektu (`zone_policy_source`), uzasadnionym poniższymi
fragmentami (`zone_policy_refs` w `data/rubric.yaml`).

| Element modelu | Źródło | Treść |
|---|---|---|
| polityka strefy = allowlista + „deny all other access” | RFC 8520 §1.7 | przykładowe polityki kończą się „Deny all other access”; klasy `local-networks`, `controller`, `my-controller`, `manufacturer`, `same-manufacturer` |
| przepływ „ruch z Rdzenia” (`cli`) jako osobna kategoria | RFC 8520 §4.6–4.7, §4.8 | klasy kontrolerów lokalnych; `direction-initiated` – kierunek inicjowania połączenia TCP |
| allowlista chmury producenta w szkicu nftables | RFC 8520 §8 | `dst-dnsname` – reguły ACL z nazwami domen dla urządzeń z kontrolerem w chmurze |
| przepływ aktualizacji dozwolony w każdej strefie IoT | NIST SP 1800-15B §4.1.2 | „an IoT device's MUD file must explicitly permit the IoT device to receive traffic from the update server” |
| ruch north/south i east/west | NIST SP 1800-15B §4.1.1 | reguły MUD ograniczają ruch do internetu oraz do innych urządzeń w sieci lokalnej |
| pesymistyczna osiągalność wewnątrz strefy | NIST SP 1800-15B §3.4.1 | przejęte urządzenie IoT może atakować urządzenia w sieci lokalnej, w której działa |
| segmentacja nie zastępuje aktualizacji; profil to sugestia | RFC 8520 §1.1; NIST SP 1800-15B §4 | MUD „will never replace the need for manufacturers to patch vulnerabilities”; decyzja należy do administratora sieci lokalnej; architektura NIST obejmuje trzy formy ochrony, w tym automatyczne aktualizacje obok MUD |
| strefa izolująca dla urządzeń bez aktualizacji | EN 303 645 V3.1.3 5.3-15A, §3.1 | zob. sekcja 2 |

## 5. Warstwy i punkty egzekwowania ↔ ITU-T Y.2060

| Element modelu | Y.2060 | Treść |
|---|---|---|
| warstwy: urządzenie – sieć – usługi/chmura – aplikacja | §8 | model odniesienia: warstwa aplikacji, warstwa wsparcia usług i aplikacji, warstwa sieci, warstwa urządzeń; zdolności zarządzania i bezpieczeństwa przekrojowo |
| Zigbee dziedziczy strefę huba | §8.4 (gateway capabilities) | bramka obsługuje urządzenia przez różne technologie (m.in. ZigBee) i konwertuje protokoły między warstwą urządzeń a warstwą sieci – urządzenie Zigbee komunikuje się z siecią IP tylko przez bramkę |
| punkt egzekwowania na routerze (VLAN + firewall) | §8.3, §8.6 | warstwa sieci: AAA i kontrola zasobów dostępu; zdolności bezpieczeństwa warstwy sieci: autoryzacja, uwierzytelnienie, poufność |
| aktualizacje jako funkcja zarządzania | §8.5 | zarządzanie urządzeniem obejmuje aktualizację firmware/oprogramowania |

## 5a. Bezpieczeństwo jako funkcja przekrojowa i domeny zaufania ↔ IoT-A ARM (rozdz. 7)

| Element modelu | IoT-A ARM | Treść |
|---|---|---|
| strefy jako domeny zaufania z osobną polityką | §7.7.1 (Trust Model domains) | w złożonych systemach IoT należy wyznaczyć domeny, z których każda obejmuje określony zbiór podmiotów, do których stosują się wybrane aspekty modelu zaufania |
| wyjątek przepływu jako obejście polityki (koszt λ w J) | §7.5.2 | „for a security policy to be effective, it must ensure that there is no functionality provided by a component that would circumvent the policy and provide unauthorised access”; Security i Management to grupy funkcjonalne przekrojowe (rys. 7.11) |
| Zigbee dziedziczy strefę huba; hub jako punkt egzekwowania dla sieci radiowej | §7.6.3.1, §7.7.2.1 | konfiguracja bramkowa WiFi ↔ ZigBee z translacją protokołów (rys. 7.18); bramka między domeną urządzeń ograniczonych a nieograniczonych może filtrować ruch do i od dołączonych węzłów według polityk sieci |
| kryteria osi Z (uwierzytelnianie, szyfrowanie) jako część warstwy bezpieczeństwa | §7.5.2.6, §7.7.2 | Security FG: rejestracja klientów, autoryzacja, bezpieczna komunikacja; model bezpieczeństwa z warstwami Service / Communication / Application Security; komponenty: Authorization, Identity Management, Trust and Reputation, Authentication, key exchange and management |
| bramka jako lokalna kotwica zaufania | §7.7.1 (Trust anchor) | kotwica zaufania może być lokalna dla podsieci, np. bramka |

## 5b. Poziomy modelu IoT World Forum (biała księga 2014)

Poziomy (rys. 1, s. 3): 1 Physical Devices & Controllers, 2 Connectivity, 3 Edge (Fog) Computing,
4 Data Accumulation, 5 Data Abstraction, 6 Application, 7 Collaboration & Processes; poziomy dolne – „Edge”,
górne – „Center”.

Sprawdzone fragmenty przydatne dla modelu:

- **Poziom 2** (rys. 3, s. 5): obejmuje m.in. „Switching and routing”, „Translation between protocols”,
  „Security at the network level”; „Level 2 functionality focuses on East-West communications”.
- **Poziom 2** (s. 4): „some legacy devices aren't IP-enabled, which will require introducing communication gateways”.
- **Poziom 4** (s. 7, podsumowanie niższych poziomów): na poziomie 2 mogą zachodzić „protocol translation or
  application of network security policy”.
- **Poziom 3** (rys. 4, s. 6): „Level 3 functionality focuses on North-South communications”; m.in. inspekcja zawartości pakietów.
- **Kierunek przepływów** (s. 3): w trybie sterowania informacja płynie od poziomu 7 do 1, w trybie monitorowania odwrotnie.
- **Security in the IoT** (s. 11): środki bezpieczeństwa muszą „Secure each device or system”, „Provide security for
  all processes at each level”, „Secure movement and communication between each level, whether north- or south-bound”;
  rys. 10 (s. 12): bezpieczeństwo przenika cały model (m.in. Secure Network Access, Secure Communications,
  Authentication/Authorization, Identity Management).

Umiejscowienie frameworku (interpretacja autorów, ZAŁOŻENIE):

| Poziom | Element modelu |
|---|---|
| 1 Physical Devices & Controllers | urządzenia oceniane – „Secure each device” ↔ oś Z |
| 2 Connectivity | punkt egzekwowania: router, VLAN-y stref, reguły nftables („application of network security policy”); ruch east-west ↔ graf osiągalności; hub Zigbee jako bramka dla urządzeń bez IP |
| 3 Edge (Fog) Computing | ruch north-south; w modelu nieobecny (brak inspekcji treści) |
| 4–6 | chmura producenta – zewnętrzny koniec przepływów `cloud` i `upd`, poza zakresem oceny |
| 7 Collaboration & Processes | użytkownicy i ich urządzenia w Rdzeniu (C); przepływ `cli` = wzorzec sterowania (od góry w dół) |

## 6. CRA – kontekst regulacyjny

- Zał. I cz. I – wymagania dotyczące właściwości produktu (powiązania z kryteriami: sekcja 2).
- Zał. I cz. II – obsługa podatności przez producenta (pkt 5: polityka CVD; pkt 6: adres kontaktowy; pkt 7–8: dystrybucja aktualizacji).
- Art. 13 ust. 8 – obsługa podatności przez okres wsparcia; art. 14 – zgłaszanie aktywnie wykorzystywanych podatności (od 11.09.2026).
- Zał. III, klasa I (produkty ważne): pkt 12 – routery i modemy (punkt egzekwowania w tym modelu), pkt 16 – asystenci głosowi smart home ogólnego przeznaczenia (archetyp `speaker`), pkt 17 – produkty smart home z funkcjami bezpieczeństwa, w tym zamki, kamery bezpieczeństwa, nianie elektroniczne (archetypy `lock`, `cheap_cam`/`local_cam` w roli kamery wejściowej i niani).

CRA nie zmienia oceny urządzeń już używanych w domu; w raporcie może uzasadniać, które kryteria staną się
wymogiem rynkowym od 11.12.2027.

## 7. Proweniencja atrybutów archetypów

Pole `note` każdego atrybutu urządzenia ocenianego (`data/archetypes.yaml`):

- `declared` – warunek przynależności do archetypu (co producent musi zadeklarować) i grupa testów
  TS 103 701, którą można sprawdzić egzemplarz; po sprawdzeniu wynik trafia do scenariusza jako
  `overrides` (proweniencja `tested`);
- `assumed` – podstawa hipotezy: cytowany fragment EN 303 645 lub NIST SP 1800-15, a gdy go brak –
  „Hipoteza o klasie urządzeń bez źródła” i sposób sprawdzenia.

Test `test_assessed_archetype_attributes_have_notes` wymaga notatki dla każdego atrybutu urządzenia
ocenianego, a dla `declared` – wskazania procedury weryfikacji.

## 8. Pozostałe TODO

- CRA – przed oddaniem raportu sprawdzić sprostowania w wersji skonsolidowanej EUR-Lex.
- Atrybuty `declared` w archetypach Zigbee (`enc`) – potwierdzić w dokumentacji stosu Zigbee.
