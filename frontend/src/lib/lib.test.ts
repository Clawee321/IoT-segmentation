import { describe, expect, it } from 'vitest';
import { label, num, plural, slug, val } from './format';

describe('format', () => {
  it('używa przecinka dziesiętnego i znaku minus', () => {
    expect(num(76.37174)).toBe('76,4');
    expect(num(-1.5, 2)).toBe('−1,50');
    expect(num(undefined)).toBe('–');
    expect(val(0.55)).toBe('0,55');
    expect(val(1 / 3)).toBe('0,33333');
  });
  it('odmienia liczebniki', () => {
    expect([1, 2, 5, 12, 22, 25].map(n => plural(n, 'wyjątek', 'wyjątki', 'wyjątków')))
      .toEqual(['wyjątek', 'wyjątki', 'wyjątków', 'wyjątków', 'wyjątki', 'wyjątków']);
  });
  it('tworzy nazwę pliku i etykietę urządzenia', () => {
    expect(slug('Dom z 7 pomieszczeniami – jedna sieć')).toBe('dom_z_7_pomieszczeniami_jedna_siec');
    expect(slug('')).toBe('scenariusz');
    expect(label('kamera_wejscie')).toBe('kamera wejscie');
  });
});
