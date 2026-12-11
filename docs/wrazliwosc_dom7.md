# Wrażliwość przydziału na współczynniki modelu

Scenariusz: Dom z 7 pomieszczeniami. Ustawienia: λ = 1,0, sieci IoT: 3, urządzeń: 20.

Punkt bazowy: J = 78,37, ryzyko 76,4 (płaska sieć 176,5), wyjątki 2, metoda: pełne przeszukanie.

Metoda: jeden parametr naraz. Zaburzenia względne ±10%, ±25%, ±50% (wagi, współczynniki modelu), bezwzględne ±0,5, ±1, ±2 pkt (punkty skal i funkcji, próg S1) oraz λ ± 0,25, ±0,5, ±1; wartości spoza dopuszczalnego zakresu pominięto. Kolumny „zmiana” podają najbliższą badaną wartość, przy której zmienia się strefa co najmniej jednego urządzenia, i liczbę takich urządzeń.

Parametry zmieniające przydział: 5 z 45.

| parametr | grupa | bazowa | zmiana poniżej | zmiana powyżej | maks. zmienionych stref | ΔJ |
|---|---|---:|---|---|---:|---|
| `impact_k_divisor` | współczynniki modelu | 40 | 30 (−25%): 1 | – | 1 | −12,0% … +33,4% |
| `s1_gate` | próg S1 | 6 | 5 (−1): 10 | 8 (+2): 7 | 10 | −0,4% … +4,6% |
| `impact_core_bonus` | współczynniki modelu | 1 | 0,5 (−50%): 1 | – | 1 | −3,3% … +2,6% |
| `lambda` | ustawienia | 1 | 0 (−1): 8 | – | 8 | −3,1% … +2,6% |
| `impact_cap` | współczynniki modelu | 3 | 1,5 (−50%): 7 | – | 7 | −0,7% … 0,0% |
| `exposure.cloud` | współczynniki modelu | 1 | – | – | – | −42,6% … +42,6% |
| `risk_base` | współczynniki modelu | 0,4 | – | – | – | −26,9% … +26,9% |
| `risk_k_slope` | współczynniki modelu | 0,06 | – | – | – | −21,9% … +21,9% |
| `capability.light` | punkty funkcji (K) | 2 | – | – | – | −13,0% … +13,7% |
| `capability.mic` | punkty funkcji (K) | 8 | – | – | – | −2,7% … +6,8% |
| `points.enc.tls` | punkty skal | 9 | – | – | – | −3,0% … +5,9% |
| `exposure.zigbee` | współczynniki modelu | 0,35 | – | – | – | −5,5% … +5,5% |
| `points.cred.unique` | punkty skal | 6 | – | – | – | −4,3% … +4,3% |
| `capability.video` | punkty funkcji (K) | 9 | – | – | – | −4,0% … +4,1% |
| `points.cred.forced` | punkty skal | 10 | – | – | – | +0,9% … +3,4% |
| `points.upd.auto` | punkty skal | 9 | – | – | – | −1,7% … +3,4% |
| `points.surf.some` | punkty skal | 6 | – | – | – | −3,1% … +3,1% |
| `points.upd.manual` | punkty skal | 4 | – | – | – | −3,0% … +3,0% |
| `capability.appliance` | punkty funkcji (K) | 4 | – | – | – | −3,0% … +3,0% |
| `weight.upd` | wagi kryteriów | 0,2 | – | – | – | −2,7% … +2,2% |
| `points.upd.none` | punkty skal | 0 | – | – | – | −2,7% … −0,7% |
| `points.vuln.published` | punkty skal | 10 | – | – | – | +0,6% … +2,6% |
| `capability.presence` | punkty funkcji (K) | 5 | – | – | – | −2,4% … +2,5% |
| `points.vuln.partial` | punkty skal | 5 | – | – | – | −2,3% … +2,3% |
| `weight.enc` | wagi kryteriów | 0,2 | – | – | – | −1,8% … +2,2% |
| `weight.cred` | wagi kryteriów | 0,2 | – | – | – | −1,7% … +2,1% |
| `points.vuln.absent` | punkty skal | 0 | – | – | – | −2,0% … −0,5% |
| `points.surf.min` | punkty skal | 10 | – | – | – | +0,5% … +1,9% |
| `points.res.none` | punkty skal | 0 | – | – | – | −1,9% … −0,5% |
| `points.enc.partial` | punkty skal | 4 | – | – | – | −1,8% … +1,8% |
| `points.surf.many` | punkty skal | 2 | – | – | – | −1,8% … +1,8% |
| `points.res.full` | punkty skal | 10 | – | – | – | +0,4% … +1,5% |
| `points.cred.universal` | punkty skal | 0 | – | – | – | −1,4% … −0,4% |
| `points.enc.none` | punkty skal | 0 | – | – | – | −1,4% … −0,4% |
| `weight.res` | wagi kryteriów | 0,1 | – | – | – | −1,3% … +1,2% |
| `points.res.partial` | punkty skal | 5 | – | – | – | −1,2% … +1,2% |
| `capability.lock` | punkty funkcji (K) | 10 | – | – | – | −0,7% … −0,2% |
| `weight.vuln` | wagi kryteriów | 0,15 | – | – | – | −0,7% … +0,6% |
| `capability.hub` | punkty funkcji (K) | 7 | – | – | – | −0,6% … +0,6% |
| `exposure.none` | współczynniki modelu | 0,35 | – | – | – | −0,6% … +0,6% |
| `weight.surf` | wagi kryteriów | 0,15 | – | – | – | −0,5% … +0,6% |
| `capability.data` | punkty funkcji (K) | 10 | – | – | – | −0,3% … −0,1% |
| `capability.media` | punkty funkcji (K) | 5 | – | – | – | 0,0% … 0,0% |
| `capability.client` | punkty funkcji (K) | 9 | – | – | – | 0,0% … 0,0% |
| `exposure.vpn` | współczynniki modelu | 0,55 | – | – | – | 0,0% … 0,0% |

## Zmiany przydziału przy najmniejszym zaburzeniu, które go zmienia

- `impact_k_divisor` = 30: pralka S3 → S2
- `s1_gate` = 5: czujnik drzwi S1 → S2, hub S1 → S2, glosnik S1 → S2, tv S2 → S1, lampa salon S1 → S2, pralka S3 → S2, lampa kuchnia S1 → S2, czujnik sypialnia S1 → S2, czujnik lazienka S1 → S2, lampa lazienka S1 → S2
- `s1_gate` = 8: czujnik drzwi S1 → S2, hub S1 → S2, lampa salon S1 → S2, lampa kuchnia S1 → S2, czujnik sypialnia S1 → S2, czujnik lazienka S1 → S2, lampa lazienka S1 → S2
- `impact_core_bonus` = 0,5: pralka S3 → S2
- `lambda` = 0: zamek S1 → S3, kamera wejscie S3 → S2, tv S2 → S3, zarowka salon S3 → S2, pralka S3 → S2, zarowka sypialnia S3 → S2, niania S3 → S2, zarowka dziecko S3 → S2
- `impact_cap` = 1,5: czujnik drzwi S1 → S2, hub S1 → S2, lampa salon S1 → S2, lampa kuchnia S1 → S2, czujnik sypialnia S1 → S2, czujnik lazienka S1 → S2, lampa lazienka S1 → S2

## Monotoniczność

Optymalne J zmienia się zgodnie z oczekiwanym kierunkiem dla wszystkich parametrów (sprawdzane tylko dla wyników pełnego przeszukania).

## Parametry bez wpływu na przydział w badanym zakresie

`weight.cred`, `weight.upd`, `weight.vuln`, `weight.enc`, `weight.surf`, `weight.res`, `points.cred.universal`, `points.cred.unique`, `points.cred.forced`, `points.upd.none`, `points.upd.manual`, `points.upd.auto`, `points.vuln.absent`, `points.vuln.partial`, `points.vuln.published`, `points.enc.none`, `points.enc.partial`, `points.enc.tls`, `points.surf.many`, `points.surf.some`, `points.surf.min`, `points.res.none`, `points.res.partial`, `points.res.full`, `capability.video`, `capability.mic`, `capability.lock`, `capability.presence`, `capability.appliance`, `capability.light`, `capability.media`, `capability.hub`, `capability.data`, `capability.client`, `risk_base`, `risk_k_slope`, `exposure.cloud`, `exposure.vpn`, `exposure.none`, `exposure.zigbee`
