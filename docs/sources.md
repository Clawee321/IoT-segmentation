# Źródła i ich weryfikacja

Stan weryfikacji: 2026-12-12. „Sprawdzone” = odwołanie porównane z tekstem dokumentu. Elementy modelu,
których źródła nie uzasadniają wprost, są w `docs/model.md` oznaczone jako ZAŁOŻENIE.

## 1. Bibliografia

| Skrót | Dokument | Status |
|---|---|---|
| EN 303 645 | ETSI EN 303 645 V3.1.3 (2024-09), *CYBER; Cyber Security for Consumer Internet of Things: Baseline Requirements* | sprawdzone (klauzule 3.1, 5.1–5.5, tab. B.1) |
| TS 103 701 | ETSI TS 103 701 V2.1.1 (2025-05), *Conformance Assessment of Baseline Requirements* – testy provisions EN 303 645 V3.1.3 | sprawdzone (2026-12-11; w modelu tylko jako odesłanie: sprawdzenie odpowiedzi o minimum) |
| CRA | Rozporządzenie (UE) 2024/2847 (*Cyber Resilience Act*), Dz.U. L 2024/2847; stosowane od 11.12.2027, art. 14 od 11.09.2026 | sprawdzone: zał. I (2026-12-11, tekst pierwotny), zał. III pkt 12, 16–19 (2026-12-12, przedruk springlex.eu). Przed oddaniem raportu sprawdzić sprostowania w wersji skonsolidowanej EUR-Lex |
| PSTI | UK Product Security and Telecommunications Infrastructure Act 2022 i rozporządzenie wykonawcze 2023; wymagania obowiązują od 29.04.2024 | sprawdzone na stronie rządu UK (gov.uk), bez tekstu ustawy |
| Check Point 2020 | Check Point Research, *Don't be silly – it's only a lightbulb*, 02.2020; CVE-2020-6007 | sprawdzone (streszczenie badania i opis na blogu Check Point) |
| RFC 8520 | E. Lear, R. Droms, D. Romascanu, *Manufacturer Usage Description Specification*, IETF RFC 8520 (03.2019) | sprawdzone (2026-12-11) |
| NIST SP 1800-15 | NIST SP 1800-15, *Securing Small-Business and Home IoT Devices: Mitigating Network-Based Attacks Using MUD* (05.2021), tom B | sprawdzone (2026-12-11) |
| NSA 2023 | NSA, *Best Practices for Securing Your Home Network*, Cybersecurity Information Sheet, 22.02.2023 | **częściowo**: potwierdzone tylko streszczenie (zalecenie segmentacji sieci bezprzewodowej); PDF niedostępny (HTTP 403). TODO: dosłowne brzmienie zalecenia |
| Y.2060 | Recommendation ITU-T Y.2060 (06/2012), *Overview of the Internet of things* | sprawdzone (2026-12-11) |
| IoT-A ARM | M. Bauer i in., *IoT Reference Model*, rozdz. 7 w: A. Bassi i in. (red.), *Enabling Things to Talk*, Springer 2013, DOI 10.1007/978-3-642-40403-0_7 | sprawdzone (rozdz. 7) |

## 2. Minimum bezpieczeństwa ↔ EN 303 645 V3.1.3

Status z tab. B.1 normy: M – obowiązkowe; C(n) – warunek zastosowania; F(x) – wymagana cecha urządzenia.

| Wymaganie w modelu | Provision | Status | Treść provision (sprawdzona) |
|---|---|---|---|
| hasła | 5.1-1 | M F(a) | „Where passwords are used to authenticate users against the device or for machine-to-machine authentication, and in any state other than the factory default, all consumer IoT device passwords shall be unique per device or defined by the user.” F(a): hasła mogą być używane do uwierzytelniania |
| zgłaszanie podatności | 5.2-1 | M | „The manufacturer shall make a vulnerability disclosure policy publicly available.” – co najmniej kontakt, termin potwierdzenia zgłoszenia, terminy informacji o postępie |
| aktualizacje | 5.3-2 | M C(15) | „The consumer IoT device shall have a secure update mechanism unless the device has a resource constraint determined by the use case that prevents the implementation.” |
| aktualizacje | 5.3-13 | M | „The manufacturer shall publish, in an accessible way that is clear and transparent to the user, the defined support period.” |
| szyfrowanie | 5.5-1 | M | „The consumer IoT device shall use best practice cryptography to communicate securely.” |

Odpowiedź „tak” w modelu oznacza spełnienie provision. Przy 5.1-1 urządzenie bez haseł spełnia
wymaganie (warunek F(a) nie zachodzi). Przy 5.3-2 i 5.3-13 model łączy oba provisions w jedno pytanie:
aktualizacje są dostarczane i okres wsparcia trwa – urządzenie po końcu wsparcia nie spełnia minimum.

Izolacja klientów i strefa Niezaufane:

- **definicja *isolable*** (§3.1): „able to be removed from the network it is connected to, where any
  functionality loss caused is related only to that connectivity and not to its main function; alternatively,
  able to be placed in a self-contained environment with other devices if and only if the integrity of devices
  within that environment can be ensured”,
- **5.3-15A** (R C(3)): „For devices that cannot have their software updated, the consumer IoT device should be isolable.”

Wniosek modelu (interpretacja): urządzenia bez minimum trafiają do wydzielonej sieci, a skoro nie da się
zapewnić integralności urządzeń w tej sieci, działa w niej izolacja klientów.

## 3. Urządzenia krytyczne ↔ CRA, zał. III (produkty ważne, klasa I)

| Pkt | Treść (skrót) | W modelu |
|---|---|---|
| 12 | routery, modemy do połączenia z internetem, przełączniki | router – punkt egzekwowania podziału (nie jest oceniany) |
| 16 | asystenci głosowi smart home ogólnego przeznaczenia | głośnik z asystentem – krytyczny |
| 17 | produkty smart home z funkcjami bezpieczeństwa, w tym inteligentne zamki, kamery bezpieczeństwa, systemy monitorowania dzieci, systemy alarmowe | zamek, kamera, niania, alarm – krytyczne |
| 18, 19 | zabawki z funkcjami interakcji, urządzenia noszone do monitorowania zdrowia | poza katalogiem modelu |

Odpowiedniki minimum w wymaganiach zasadniczych CRA (zał. I, tekst pierwotny): hasła – cz. I pkt 2 lit. b
i d; aktualizacje – cz. I pkt 2 lit. c, cz. II pkt 7 i 8; zgłaszanie podatności – cz. II pkt 5 i 6;
szyfrowanie – cz. I pkt 2 lit. e i f.

## 4. PSTI (Wielka Brytania)

Od 29.04.2024 producent urządzeń konsumenckich podłączanych do sieci musi: nie stosować uniwersalnych
haseł domyślnych, publikować sposób zgłaszania problemów bezpieczeństwa i publikować minimalny okres
dostarczania aktualizacji bezpieczeństwa. Odpowiadają one provisions 5.1-1, 5.2-1 i 5.3-13 – trzem
z czterech wymagań minimum w modelu.

## 5. Hub Zigbee jako najsłabsze ogniwo ↔ Check Point 2020

Badacze przejęli żarówkę Zigbee, a przez nią – wykorzystując podatność mostka w obsłudze Zigbee
(CVE-2020-6007) – sam mostek, jedyne urządzenie obecne jednocześnie w sieci Zigbee i w sieci IP. Z mostka
atak przechodzi do sieci IP. W modelu: hub jest zaufany tylko razem z całą swoją siecią Zigbee, a urządzenia
Zigbee należą do strefy huba (reguła 2).

## 6. Polityka połączeń ↔ RFC 8520, NIST SP 1800-15

| Element modelu | Źródło | Treść |
|---|---|---|
| domyślne „deny”, dozwolone tylko opisane połączenia | RFC 8520 §1.7 | przykładowe polityki MUD kończą się „Deny all other access” |
| internet tylko do usług producenta | RFC 8520 §8 | reguły z nazwami domen (`dst-dnsname`) dla urządzeń z kontrolerem w chmurze; klasy `manufacturer`, `controller` |
| kierunek inicjowania połączenia | RFC 8520 §4.6–4.8 | `direction-initiated` – kto inicjuje połączenie TCP |
| ruch do internetu i do urządzeń lokalnych | NIST SP 1800-15B §4.1.1 | reguły MUD ograniczają ruch do internetu (north/south) i do innych urządzeń w sieci lokalnej (east/west) |
| pesymistyczny zasięg wewnątrz sieci | NIST SP 1800-15B §3.4.1 | przejęte urządzenie IoT może atakować urządzenia w sieci lokalnej, w której działa |
| segmentacja nie zastępuje aktualizacji | RFC 8520 §1.1 | MUD „will never replace the need for manufacturers to patch vulnerabilities” |

## 7. Tło: warstwy, bramki, domeny zaufania

| Element modelu | Źródło | Treść |
|---|---|---|
| urządzenie Zigbee łączy się z siecią IP tylko przez bramkę | Y.2060 §8.4 | bramka obsługuje urządzenia w różnych technologiach (m.in. ZigBee) i tłumaczy protokoły między warstwą urządzeń a siecią |
| router jako punkt egzekwowania | Y.2060 §8.3, §8.6 | warstwa sieci: AAA, kontrola dostępu; zdolności bezpieczeństwa warstwy sieci |
| strefy jako domeny zaufania | IoT-A ARM §7.7.1 | w złożonych systemach IoT wyznacza się domeny, do których stosuje się wybrane aspekty modelu zaufania |
| przejście tylko dla urządzenia, do którego nie sięga niezaufane | IoT-A ARM §7.5.2 | „for a security policy to be effective, it must ensure that there is no functionality provided by a component that would circumvent the policy and provide unauthorised access” |
| hub filtruje ruch sieci radiowej | IoT-A ARM §7.7.2.1 | bramka między domeną urządzeń ograniczonych a resztą sieci może filtrować ruch według polityk |

## 8. TODO

- NSA 2023 – dosłowne brzmienie zalecenia segmentacji (PDF niedostępny automatycznie; pobrać ręcznie).
- CRA – sprawdzić sprostowania w wersji skonsolidowanej EUR-Lex.
- PSTI – przy cytowaniu w raporcie podać rozporządzenie (*The Product Security and Telecommunications
  Infrastructure (Security Requirements for Relevant Connectable Products) Regulations 2023*) i sprawdzić
  numery jego przepisów w tekście.
