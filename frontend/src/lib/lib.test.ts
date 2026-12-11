import { describe, expect, it } from 'vitest';
import { num, plural, signed, slug, val } from './format';
import { parseValues } from './values';

describe('format', () => {
  it('używa przecinka dziesiętnego i znaku minus', () => {
    expect(num(76.37174)).toBe('76,4');
    expect(num(-1.5, 2)).toBe('−1,50');
    expect(num(undefined)).toBe('–');
    expect(val(0.55)).toBe('0,55');
    expect(val(1 / 3)).toBe('0,33333');
    expect(signed(2.04)).toBe('+2,0');
    expect(signed(-0.5)).toBe('−0,5');
    expect(signed(0)).toBe('±0,0');
  });
  it('odmienia liczebniki', () => {
    expect([1, 2, 5, 12, 22, 25].map(n => plural(n, 'wyjątek', 'wyjątki', 'wyjątków')))
      .toEqual(['wyjątek', 'wyjątki', 'wyjątków', 'wyjątków', 'wyjątki', 'wyjątków']);
  });
  it('tworzy nazwę pliku', () => {
    expect(slug('Dom z 7 pomieszczeniami – jedna sieć')).toBe('dom_z_7_pomieszczeniami_jedna_siec');
    expect(slug('')).toBe('scenariusz');
  });
});

describe('parseValues', () => {
  it('pusty tekst = domyślna siatka', () => expect(parseValues('  ')).toBeNull());
  it('lista', () => expect(parseValues('0,5 1; 2')).toEqual([0.5, 1, 2]));
  it('zakres', () => expect(parseValues('0,02:0,05:0,01')).toEqual([0.02, 0.03, 0.04, 0.05]));
  it('błędy', () => {
    expect(() => parseValues('a b')).toThrow('nie jest liczbą');
    expect(() => parseValues('1:0:1')).toThrow('od ≤ do');
    expect(() => parseValues('1:2')).toThrow('od:do:krok');
    expect(() => parseValues('0:1000:1')).toThrow('Maksymalnie');
  });
});
