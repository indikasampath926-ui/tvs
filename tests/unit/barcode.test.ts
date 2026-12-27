import { describe, expect, it } from 'vitest';
import { CODE128_PATTERNS, QUIET_ZONE, barcodeProblem, code128Bars, code128Values, code128Widths } from '@/lib/barcode';

/** Reads the widths back to text (an independent decoder), checking the checksum on the way. */
function decode(widths: number[]): string {
  const symbols: number[] = [];
  for (let i = 0; i < widths.length; i += 6) {
    const chunk = widths.slice(i, i + (widths.length - i === 7 ? 7 : 6)).join('');
    const v = CODE128_PATTERNS.indexOf(chunk);
    if (v < 0) throw new Error(`unknown pattern ${chunk}`);
    symbols.push(v);
    if (v === 106) break;
  }
  const data = symbols.slice(0, -2);
  const check = data.reduce((s, v, k) => s + v * (k === 0 ? 1 : k), 0) % 103;
  expect(symbols.at(-2)).toBe(check);
  let set = data[0] === 105 ? 'C' : 'B';
  let out = '';
  for (const v of data.slice(1)) {
    if (set === 'B' && v === 99) set = 'C';
    else if (set === 'C' && v === 100) set = 'B';
    else out += set === 'C' ? String(v).padStart(2, '0') : String.fromCharCode(v + 32);
  }
  return out;
}

describe('Code 128 barcodes', () => {
  it('has 107 distinct patterns of the right width', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, i) => expect([...p].reduce((s, d) => s + Number(d), 0)).toBe(i === 106 ? 13 : 11));
  });

  it('encodes known values (checked against a scanner decoder)', () => {
    expect(code128Values('N6225330')).toEqual([104, 46, 22, 99, 22, 53, 30, 97, 106]);
    expect(code128Values('12345')).toEqual([104, 17, 99, 23, 45, 53, 106]);
    expect(code128Values('Hello World!')).toEqual([104, 40, 69, 76, 76, 79, 0, 55, 79, 82, 76, 68, 1, 55, 106]);
  });

  it.each(['N6225330', 'K2040540', '3171090', 'ND120450', 'ABC-12/x y', '12', '1234', '123456789012', 'A1234567B', 'x', '00000000', '~`{|}'])(
    'round-trips %s',
    (sku) => {
      expect(decode(code128Widths(sku))).toBe(sku);
    },
  );

  it('uses set C for all-digit codes and keeps quiet zones', () => {
    expect(code128Values('123456')[0]).toBe(105);
    const { bars, width } = code128Bars('AB12');
    expect(bars[0].x).toBe(QUIET_ZONE);
    const last = bars.at(-1)!;
    expect(width - (last.x + last.w)).toBe(QUIET_ZONE);
  });

  it('refuses text a scanner could not read back', () => {
    expect(barcodeProblem('')).toMatch(/empty/);
    expect(barcodeProblem('AXLE 12×240')).toMatch(/×/);
    expect(barcodeProblem('A'.repeat(41))).toMatch(/too long/);
    expect(barcodeProblem('N6225330')).toBeNull();
    expect(() => code128Values('é')).toThrow();
  });
});
