import { describe, expect, it } from 'vitest';
import { checkSheet, findHeaderRow, mapHeaders, mappedFields, planRow } from '@/lib/inventory-import';

describe('inventory import: flexible columns', () => {
  it('only SKU is required; any other combination of columns is accepted', () => {
    expect(mapHeaders(['Item No', 'Price']).map).toEqual({ sku: 0, sellingPrice: 1 });
    expect(mapHeaders(['Qty', 'Part Number']).map).toEqual({ sku: 1, stock: 0 });
    expect(mapHeaders(['Price', 'Qty']).missing).toEqual(['SKU']);
  });

  it('reads only the mapped columns; unmapped and empty cells are null (left unchanged)', () => {
    const { checked } = checkSheet([
      ['SKU', 'Selling Price', 'Notes'],
      ['oil-1', '3,600', 'ignored'],
      ['OIL-2', '', 'x'],
      ['', '', ''], // blank line — ignored
    ]);
    expect(checked).toHaveLength(2);
    expect(checked[0]).toMatchObject({ line: 2, errors: [], row: { sku: 'OIL-1', sellingPrice: 3600, name: null, stock: null, costPrice: null } });
    expect(checked[1].row.sellingPrice).toBeNull();
  });

  it('a mapping chosen by the user overrides the guessed one', () => {
    const { checked } = checkSheet(
      [
        ['Code', 'Amount'],
        ['A1', '12'],
      ],
      { sku: 0, stock: 1 },
    );
    expect(checked[0].row).toMatchObject({ sku: 'A1', stock: 12, sellingPrice: null });
  });

  it('existing SKUs are updated; new SKUs are created only with name, cost and selling price', () => {
    const priceOnly = mappedFields({ sku: 0, sellingPrice: 1 });
    const row = { sku: 'X', name: null, category: null, costPrice: null, sellingPrice: 100, stock: null, minStock: null, warranty: null };
    expect(planRow(row, true, priceOnly).action).toBe('update');
    expect(planRow({ ...row, sellingPrice: null }, true, priceOnly).action).toBe('unchanged');
    expect(planRow(row, false, priceOnly).action).toBe('not-found');

    const full = mappedFields({ sku: 0, name: 1, costPrice: 2, sellingPrice: 3 });
    expect(planRow({ ...row, name: 'Oil', costPrice: 80 }, false, full).action).toBe('create');
    expect(planRow({ ...row, name: 'Oil', costPrice: null }, false, full)).toMatchObject({ action: 'error', errors: ['Cost Price is empty (needed for a new part)'] });
  });

  it('bad values in mapped columns are still errors', () => {
    const { checked } = checkSheet([
      ['SKU', 'Qty', 'SKU 2'],
      ['A', '2.5'],
      ['A', '3'],
    ]);
    expect(checked[0].errors).toContain('Stock qty must be a whole number ≥ 0');
    expect(checked[1].errors[0]).toMatch(/Duplicate SKU/);
  });

  it('reads a supplier price list: title lines skipped, PART NUMBERS + NEW MRP (not OLD MRP)', () => {
    const rows = [
      ['TVS Lanka (PVT) Ltd.'],
      ['Genuine 2W Spare Parts Price list as at 13.11.2026'],
      [],
      ['PART NUMBERS', 'PART DECRIPTION', 'OLD MRP', 'NEW MRP'],
      ['0034014', 'PIN KICK STARTER PAWL (ALT)', 110, 120],
      ['0097050', 'C D I UNIT ASSEMBLY', '13,740', '14,100'],
    ];
    const h = findHeaderRow(rows);
    expect(h).toBe(3);
    const { map } = mapHeaders(rows[h]);
    expect(map).toMatchObject({ sku: 0, name: 1, sellingPrice: 3 });
    const { checked } = checkSheet(rows.slice(h), { sku: map.sku, sellingPrice: map.sellingPrice }, h + 1);
    expect(checked.map((c) => [c.line, c.row.sku, c.row.sellingPrice])).toEqual([
      [5, '0034014', 120],
      [6, '0097050', 14100],
    ]);
  });

  it('header row defaults to the first row when no SKU column is found', () => {
    expect(findHeaderRow([['Price'], ['1']])).toBe(0);
    expect(mapHeaders(['Part No.', 'MRP']).map).toEqual({ sku: 0, sellingPrice: 1 });
  });
});
