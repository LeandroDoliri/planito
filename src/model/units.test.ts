import { describe, expect, it } from 'vitest';
import { formatArea, formatCm, formatMeters, parseLength } from './units';

describe('parseLength', () => {
  it.each([
    ['350', 3500], ['350 cm', 3500], ['3,5 m', 3500], ['3.5 m', 3500], ['3.5m', 3500], [' 62,5 ', 625],
    ['4 metros', 4000], ['3 mts', 3000], ['3500 mm', 3500], [',9 m', 900], ['3,505 m', 3505],
  ])('%s → %d mm', (text, mm) => expect(parseLength(text)).toEqual({ ok: true, mm }));

  it.each(['', 'hola', '-5', '3 5', '3,5,2', '1.200', '1e3', '5 km'])('rechaza «%s»', (text) => expect(parseLength(text).ok).toBe(false));
});

it('formatea en castellano', () => {
  expect(formatMeters(3500)).toBe('3,50 m');
  expect(formatMeters(12345)).toBe('12,345 m');
  expect(formatCm(3505)).toBe('350,5');
  expect(formatArea(14e6)).toBe('14,00 m²');
});
