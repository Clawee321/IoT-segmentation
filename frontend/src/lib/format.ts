// Formatowanie liczb po polsku – odpowiednik engine/fmt.py (tylko wyświetlanie).

/** 9 → „9,00” */
export const f2 = (x: number): string => x.toFixed(2).replace(".", ",");

/** Liczba bez zbędnych zer: 6 → „6”, 0.5 → „0,5”. */
export const num = (x: number): string =>
  Number.isInteger(x) ? String(x) : String(Number(x.toPrecision(6))).replace(".", ",");

/** Odmiana: plural(2, "urządzenie", "urządzenia", "urządzeń") → „urządzenia”. */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) return few;
  return many;
}

export const count = (n: number, one: string, few: string, many: string) => `${n} ${plural(n, one, few, many)}`;

/** „S1 · zaufane” – kod i nazwa strefy (etykieta z silnika może już zawierać kod). */
export const zoneText = (code: string, label: string): string =>
  label.startsWith(code) ? label : `${code} · ${label}`;
