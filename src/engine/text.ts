/** Nazwa w cudzysłowie polskim. */
export const q = (s: string) => `„${s}”`;

/** Liczba z rzeczownikiem w odpowiedniej formie: 1 urządzenie, 3 urządzenia, 5 urządzeń. */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  const word = n === 1 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
  return `${n} ${word}`;
}

export const devicesN = (n: number) => plural(n, "urządzenie", "urządzenia", "urządzeń");

/** „a”, „a i b”, „a, b i c”. */
export function joinAnd(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} i ${items[items.length - 1]}`;
}

/** Najwyżej dwie nazwy, resztę zastępuje liczba: „a”, „b” i 3 inne. */
export function fewNames(names: string[]): string {
  if (names.length <= 3) return joinAnd(names.map(q));
  return `${names.slice(0, 2).map(q).join(", ")} i ${names.length - 2} inne`;
}
