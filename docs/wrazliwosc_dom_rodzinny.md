# Wrażliwość przydziału na współczynniki modelu

Scenariusz: Dom rodzinny z monitoringiem i NAS. Ustawienia: λ = 1,0, sieci IoT: 3, urządzeń: 20.

Punkt bazowy: J = 64,90, ryzyko 59,9 (płaska sieć 142,1), wyjątki 5, metoda: pełne przeszukanie.

Metoda: jeden parametr naraz. Zaburzenia względne ±10%, ±25%, ±50% (wagi, współczynniki modelu), bezwzględne ±0,5, ±1, ±2 pkt (punkty skal i funkcji, próg S1) oraz λ ± 0,25, ±0,5, ±1; wartości spoza dopuszczalnego zakresu pominięto. Kolumny „zmiana” podają najbliższą badaną wartość, przy której zmienia się strefa co najmniej jednego urządzenia, i liczbę takich urządzeń.

Parametry zmieniające przydział: 1 z 45.

| parametr | grupa | bazowa | zmiana poniżej | zmiana powyżej | maks. zmienionych stref | ΔJ |
|---|---|---:|---|---|---:|---|
| `s1_gate` | próg S1 | 6 | 5 (−1): 11 | 8 (+2): 9 | 11 | −0,3% … +11,2% |
| `exposure.cloud` | współczynniki modelu | 1 | – | – | – | −38,4% … +38,4% |
| `impact_k_divisor` | współczynniki modelu | 40 | – | – | – | −9,7% … +29,0% |
| `risk_base` | współczynniki modelu | 0,4 | – | – | – | −26,2% … +26,2% |
| `risk_k_slope` | współczynniki modelu | 0,06 | – | – | – | −20,0% … +20,0% |
| `capability.light` | punkty funkcji (K) | 2 | – | – | – | −12,3% … +13,2% |
| `points.enc.tls` | punkty skal | 9 | – | – | – | −4,0% … +8,1% |
| `lambda` | ustawienia | 1 | – | – | – | −7,7% … +7,7% |
| `capability.mic` | punkty funkcji (K) | 8 | – | – | – | −3,5% … +6,0% |
| `exposure.zigbee` | współczynniki modelu | 0,35 | – | – | – | −6,0% … +6,0% |
| `points.cred.unique` | punkty skal | 6 | – | – | – | −5,0% … +5,0% |
| `points.cred.forced` | punkty skal | 10 | – | – | – | +1,2% … +5,0% |
| `points.upd.auto` | punkty skal | 9 | – | – | – | −2,5% … +5,0% |
| `points.surf.some` | punkty skal | 6 | – | – | – | −4,3% … +4,3% |
| `impact_core_bonus` | współczynniki modelu | 1 | – | – | – | −4,3% … +4,3% |
| `points.vuln.published` | punkty skal | 10 | – | – | – | +0,9% … +3,7% |
| `points.upd.manual` | punkty skal | 4 | – | – | – | −3,6% … +3,6% |
| `weight.upd` | wagi kryteriów | 0,2 | – | – | – | −3,0% … +2,5% |
| `weight.enc` | wagi kryteriów | 0,2 | – | – | – | −2,3% … +2,8% |
| `points.vuln.partial` | punkty skal | 5 | – | – | – | −2,7% … +2,7% |
| `capability.appliance` | punkty funkcji (K) | 4 | – | – | – | −2,7% … +2,7% |
| `weight.cred` | wagi kryteriów | 0,2 | – | – | – | −2,2% … +2,7% |
| `capability.presence` | punkty funkcji (K) | 5 | – | – | – | −2,5% … +2,6% |
| `capability.video` | punkty funkcji (K) | 9 | – | – | – | −2,4% … +2,4% |
| `points.res.full` | punkty skal | 10 | – | – | – | +0,6% … +2,3% |
| `points.surf.min` | punkty skal | 10 | – | – | – | +0,5% … +2,1% |
| `points.upd.none` | punkty skal | 0 | – | – | – | −2,1% … −0,5% |
| `points.enc.partial` | punkty skal | 4 | – | – | – | −1,9% … +1,9% |
| `impact_cap` | współczynniki modelu | 3 | – | – | – | −1,7% … 0,0% |
| `points.surf.many` | punkty skal | 2 | – | – | – | −1,6% … +1,6% |
| `points.res.none` | punkty skal | 0 | – | – | – | −1,6% … −0,4% |
| `points.vuln.absent` | punkty skal | 0 | – | – | – | −1,6% … −0,4% |
| `points.res.partial` | punkty skal | 5 | – | – | – | −1,5% … +1,5% |
| `weight.res` | wagi kryteriów | 0,1 | – | – | – | −1,3% … +1,1% |
| `exposure.vpn` | współczynniki modelu | 0,55 | – | – | – | −1,1% … +1,1% |
| `capability.lock` | punkty funkcji (K) | 10 | – | – | – | −0,8% … −0,2% |
| `points.cred.universal` | punkty skal | 0 | – | – | – | −0,7% … −0,2% |
| `points.enc.none` | punkty skal | 0 | – | – | – | −0,7% … −0,2% |
| `weight.surf` | wagi kryteriów | 0,15 | – | – | – | −0,7% … +0,6% |
| `capability.hub` | punkty funkcji (K) | 7 | – | – | – | −0,7% … +0,7% |
| `exposure.none` | współczynniki modelu | 0,35 | – | – | – | −0,7% … +0,7% |
| `weight.vuln` | wagi kryteriów | 0,15 | – | – | – | −0,4% … +0,4% |
| `capability.data` | punkty funkcji (K) | 10 | – | – | – | −0,4% … −0,1% |
| `capability.media` | punkty funkcji (K) | 5 | – | – | – | 0,0% … 0,0% |
| `capability.client` | punkty funkcji (K) | 9 | – | – | – | 0,0% … 0,0% |

## Zmiany przydziału przy najmniejszym zaburzeniu, które go zmienia

- `s1_gate` = 5: kamera wejscie S2 → S1, kamera ogrod S2 → S1, tv S2 → S1, glosnik S1 → S2, hub S1 → S2, czujnik drzwi S1 → S2, czujnik ogrod S1 → S2, czujnik sypialnia S1 → S2, lampa salon S1 → S2, lampa kuchnia S1 → S2, lampa dziecko S1 → S2
- `s1_gate` = 8: kamera wejscie S2 → S1, kamera ogrod S2 → S1, hub S1 → S2, czujnik drzwi S1 → S2, czujnik ogrod S1 → S2, czujnik sypialnia S1 → S2, lampa salon S1 → S2, lampa kuchnia S1 → S2, lampa dziecko S1 → S2

## Monotoniczność

Optymalne J zmienia się zgodnie z oczekiwanym kierunkiem dla wszystkich parametrów (sprawdzane tylko dla wyników pełnego przeszukania).

## Parametry bez wpływu na przydział w badanym zakresie

`lambda`, `weight.cred`, `weight.upd`, `weight.vuln`, `weight.enc`, `weight.surf`, `weight.res`, `points.cred.universal`, `points.cred.unique`, `points.cred.forced`, `points.upd.none`, `points.upd.manual`, `points.upd.auto`, `points.vuln.absent`, `points.vuln.partial`, `points.vuln.published`, `points.enc.none`, `points.enc.partial`, `points.enc.tls`, `points.surf.many`, `points.surf.some`, `points.surf.min`, `points.res.none`, `points.res.partial`, `points.res.full`, `capability.video`, `capability.mic`, `capability.lock`, `capability.presence`, `capability.appliance`, `capability.light`, `capability.media`, `capability.hub`, `capability.data`, `capability.client`, `risk_base`, `risk_k_slope`, `exposure.cloud`, `exposure.vpn`, `exposure.none`, `exposure.zigbee`, `impact_k_divisor`, `impact_cap`, `impact_core_bonus`
