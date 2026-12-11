/* Parser listy wartości do przemiatania parametru (pole tekstowe w widoku „Wrażliwość”). */

export const MAX_VALUES = 200;

const toNum = (t: string): number => {
  const v = Number(t.trim().replace(',', '.'));
  if (t.trim() === '' || !Number.isFinite(v)) throw new Error(`„${t.trim()}” nie jest liczbą`);
  return v;
};

/**
 * Pusty tekst → null (domyślna siatka silnika).
 * „od:do:krok” → zakres (np. 0,02:0,12:0,01); w przeciwnym razie lista rozdzielona spacjami lub średnikami.
 */
export function parseValues(text: string): number[] | null {
  const s = text.trim();
  if (!s) return null;
  const parts = s.split(':');
  if (parts.length === 3) {
    const [a, b, step] = parts.map(toNum);
    if (!(step > 0) || b < a) throw new Error('Zakres od:do:krok wymaga od ≤ do i kroku > 0');
    const out: number[] = [];
    for (let i = 0; ; i++) {
      const v = +(a + i * step).toPrecision(12);
      if (v > b + step * 1e-9) break;
      out.push(v);
      if (out.length > MAX_VALUES) throw new Error(`Maksymalnie ${MAX_VALUES} wartości`);
    }
    return out;
  }
  if (parts.length !== 1) throw new Error('Zakres zapisz jako od:do:krok');
  const out = s.split(/[\s;]+/).filter(Boolean).map(toNum);
  if (out.length > MAX_VALUES) throw new Error(`Maksymalnie ${MAX_VALUES} wartości`);
  return out;
}
