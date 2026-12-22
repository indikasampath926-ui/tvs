import { beforeEach, describe, expect, it } from 'vitest';
import { importParts } from '@/actions/inventory';
import { query } from '@/lib/db';
import { addPartFixture, fails, ok, resetDb, signInAs } from './helpers';

type Row = { sku: string; name: string; costPrice: number; sellingPrice: number; stock: number; minStock: number; warranty: string | null };
const partBySku = async (sku: string) =>
  (
    await query<Row>(
      `SELECT sku, part_name AS name, cost_price AS costPrice, selling_price AS sellingPrice, stock_qty AS stock, min_stock_alert AS minStock, warranty
       FROM inventory_parts WHERE sku = ?`,
      [sku],
    )
  ).map((r) => ({ ...r, costPrice: Number(r.costPrice), sellingPrice: Number(r.sellingPrice) }))[0];

let sku: string;
beforeEach(async () => {
  const u = await resetDb();
  signInAs(u.admin);
  // Engine Oil 1L: selling 2,500, cost 1,800, stock 10, min stock 2.
  const id = await addPartFixture('Engine Oil 1L', 2500, 10, 1800);
  sku = (await query<{ sku: string }>('SELECT sku FROM inventory_parts WHERE id = ?', [id]))[0].sku;
});

const replace = { existing: 'update', stockMode: 'replace' } as const;

describe('inventory import with mapped columns', () => {
  it('SKU + Selling Price updates only the price', async () => {
    ok(await importParts([{ sku, sellingPrice: 2750 }], replace, 2, ['sku', 'sellingPrice']));
    expect(await partBySku(sku)).toMatchObject({ name: 'Engine Oil 1L', costPrice: 1800, sellingPrice: 2750, stock: 10, minStock: 2 });
  });

  it('SKU + Stock Qty updates only the stock — replaced or added', async () => {
    ok(await importParts([{ sku, stock: 4 }], replace, 2, ['sku', 'stock']));
    expect(await partBySku(sku)).toMatchObject({ sellingPrice: 2500, stock: 4 });
    ok(await importParts([{ sku, stock: 6 }], { existing: 'update', stockMode: 'add' }, 2, ['sku', 'stock']));
    expect((await partBySku(sku)).stock).toBe(10);
  });

  it('an empty cell leaves that value unchanged; SKUs not in inventory are skipped without the new-part columns', async () => {
    const res = ok(await importParts([{ sku, sellingPrice: null }, { sku: 'NEW-1', sellingPrice: 99 }], replace, 2, ['sku', 'sellingPrice']));
    expect(res).toMatch(/0 added, 0 updated, 1 skipped \(SKU not in inventory\), 1 unchanged/);
    expect((await partBySku(sku)).sellingPrice).toBe(2500);
    expect(await partBySku('NEW-1')).toBeUndefined();
  });

  it('new parts are created when Part Name, Cost and Selling Price are mapped; defaults fill the rest', async () => {
    ok(
      await importParts(
        [{ sku: 'new-2', name: 'Brake Pads', costPrice: 900, sellingPrice: 1400 }],
        replace,
        2,
        ['sku', 'name', 'costPrice', 'sellingPrice'],
      ),
    );
    expect(await partBySku('NEW-2')).toMatchObject({ name: 'Brake Pads', costPrice: 900, sellingPrice: 1400, stock: 0, minStock: 5, warranty: null });
    fails(await importParts([{ sku: 'NEW-3', name: 'Chain', costPrice: null, sellingPrice: 500 }], replace, 7, ['sku', 'name', 'costPrice', 'sellingPrice']), /Row 7: Cost Price is empty/);
  });

  it('SKU must be mapped', async () => {
    fails(await importParts([{ sellingPrice: 10 }], replace, 2, ['sellingPrice']), /Map a column to SKU/);
  });
});
