/* Formatowanie liczb i tekstów (polski zapis: przecinek dziesiętny). Bez logiki modelu. */

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Liczba z `d` miejscami po przecinku; brak wartości → „–”. */
export const num = (x: number | null | undefined, d = 1): string =>
  isNum(x) ? x.toFixed(d).replace('.', ',').replace('-', '−') : '–';

/** Wartość parametru: do 5 cyfr znaczących, bez zbędnych zer. */
export const val = (x: number | null | undefined): string =>
  isNum(x) ? String(+x.toPrecision(5)).replace('.', ',').replace('-', '−') : '–';

/** Liczba całkowita z separatorem tysięcy. */
export const int = (x: number | null | undefined): string => (isNum(x) ? x.toLocaleString('pl-PL') : '–');

/** Różnica ze znakiem: +1,2 / −3,0 / ±0,0. */
export const signed = (x: number, d = 1): string =>
  (x > 1e-9 ? '+' : x < -1e-9 ? '−' : '±') + Math.abs(x).toFixed(d).replace('.', ',');

/** Odmiana liczebnika: plural(2, 'wyjątek', 'wyjątki', 'wyjątków') → 'wyjątki'. */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/** Identyfikator urządzenia do wyświetlenia: kamera_wejscie → kamera wejscie. */
export const label = (id: string): string => id.replace(/_/g, ' ');

/** Czy źródło oznacza wartość nieskalibrowaną (ZAŁOŻENIE). */
export const isAssumption = (source: string | null | undefined): boolean => /ZAŁOŻENIE/.test(source ?? '');

/** Nazwa pliku z nazwy scenariusza: „Dom z 7 pomieszczeniami” → dom_z_7_pomieszczeniami. */
export function slug(s: string | null | undefined): string {
  const out = String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase();
  return out || 'scenariusz';
}

/** Identyfikator urządzenia lub pomieszczenia akceptowany przez silnik. */
export const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
