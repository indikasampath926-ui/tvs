'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, num, runAction, text } from '@/lib/action-utils';
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS, checkRow, type ImportKey, type ImportRow } from '@/lib/inventory-import';

export interface ImportOptions {
  /** What to do when a SKU already exists in inventory. */
  existing: 'update' | 'skip';
  /** For existing SKUs being updated: replace the stock count or add to it. */
  stockMode: 'replace' | 'add';
}

/** Bulk create/update parts by SKU from a CSV/Excel upload (all-or-nothing). */
export async function importParts(rows: ImportRow[], opts: ImportOptions) {
  return runAction(async () => {
    await requirePermission('inventory', 'add');
    if (!Array.isArray(rows) || rows.length === 0) throw new UserError('The file has no rows to import.');
    if (rows.length > MAX_IMPORT_ROWS) throw new UserError(`Import at most ${MAX_IMPORT_ROWS} rows at a time.`);
    const existingMode = opts?.existing === 'skip' ? 'skip' : 'update';
    const addStock = opts?.stockMode === 'add';

    // Re-validate on the server with the same rules the preview used.
    const keys = IMPORT_COLUMNS.map((c) => c.key);
    const map = Object.fromEntries(keys.map((k, i) => [k, i])) as Record<ImportKey, number>;
    const seen = new Set<string>();
    const clean = rows.map((r, i) => {
      const checked = checkRow(keys.map((k) => r?.[k]), map, i + 2);
      if (checked.errors.length) throw new UserError(`Row ${i + 2}: ${checked.errors.join(', ')}`);
      if (seen.has(checked.row.sku)) throw new UserError(`Row ${i + 2}: duplicate SKU ${checked.row.sku}`);
      seen.add(checked.row.sku);
      return checked.row;
    });

    return withTransaction(async (conn) => {
      const existing = new Set<string>();
      for (let i = 0; i < clean.length; i += 1000) {
        const found = await query<{ sku: string }>('SELECT sku FROM inventory_parts WHERE sku IN (?)', [clean.slice(i, i + 1000).map((r) => r.sku)], conn);
        found.forEach((f) => existing.add(f.sku.toUpperCase()));
      }
      const toWrite = existingMode === 'skip' ? clean.filter((r) => !existing.has(r.sku)) : clean;
      const created = toWrite.filter((r) => !existing.has(r.sku)).length;
      const updated = toWrite.length - created;
      const skipped = clean.length - toWrite.length;

      const stockExpr = addStock ? 'stock_qty + VALUES(stock_qty)' : 'VALUES(stock_qty)';
      for (let i = 0; i < toWrite.length; i += 500) {
        await execute(
          `INSERT INTO inventory_parts (sku, part_name, category, cost_price, selling_price, stock_qty, min_stock_alert, warranty) VALUES ?
           ON DUPLICATE KEY UPDATE part_name = VALUES(part_name), category = VALUES(category), cost_price = VALUES(cost_price),
             selling_price = VALUES(selling_price), stock_qty = ${stockExpr}, min_stock_alert = VALUES(min_stock_alert),
             warranty = VALUES(warranty)`,
          [toWrite.slice(i, i + 500).map((r) => [r.sku, r.name, r.category, r.costPrice, r.sellingPrice, r.stock, r.minStock, r.warranty || null])],
          conn,
        );
      }
      const summary = `${created} added, ${updated} updated${skipped ? `, ${skipped} skipped (already existed)` : ''}`;
      await logActivity(conn, 'Inventory', `Imported inventory from file: ${summary}${updated && addStock ? ' — stock added to existing' : ''}`);
      return `Import complete: ${summary}`;
    });
  });
}

export interface PartInput {
  sku: string;
  name: string;
  category: string;
  costPrice: number | string;
  sellingPrice: number | string;
  stock: number | string;
  minStock: number | string;
  warranty?: string;
}

function cleanPart(p: PartInput) {
  return {
    sku: text(p.sku, 'SKU', { required: true, max: 40 }).toUpperCase(),
    name: text(p.name, 'Part name', { required: true, max: 150 }),
    category: text(p.category, 'Category', { required: true, max: 60 }),
    costPrice: num(p.costPrice, 'Cost price', { min: 0 }),
    sellingPrice: num(p.sellingPrice, 'Selling price', { min: 0 }),
    stock: num(p.stock || 0, 'Stock quantity', { min: 0, int: true }),
    minStock: num(p.minStock || 0, 'Minimum stock alert', { min: 0, int: true }),
    warranty: text(p.warranty, 'Warranty', { max: 50 }) || null,
  };
}

export async function addPart(input: PartInput) {
  return runAction(async () => {
    await requirePermission('inventory', 'add');
    const p = cleanPart(input);
    await execute(
      `INSERT INTO inventory_parts (sku, part_name, category, cost_price, selling_price, stock_qty, min_stock_alert, warranty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.sku, p.name, p.category, p.costPrice, p.sellingPrice, p.stock, p.minStock, p.warranty],
    );
    await logActivity(undefined, 'Inventory', `Added new inventory item: ${p.name} (${p.stock} units)`);
    return `Added ${p.name} to inventory`;
  });
}

export async function updatePart(partId: number, input: PartInput) {
  return runAction(async () => {
    await requirePermission('inventory', 'edit');
    const p = cleanPart(input);
    const res = await execute(
      `UPDATE inventory_parts SET sku = ?, part_name = ?, category = ?, cost_price = ?, selling_price = ?,
              stock_qty = ?, min_stock_alert = ?, warranty = ? WHERE id = ?`,
      [p.sku, p.name, p.category, p.costPrice, p.sellingPrice, p.stock, p.minStock, p.warranty, id(partId, 'Part')],
    );
    if (res.affectedRows === 0) throw new UserError('Part not found.');
    await logActivity(undefined, 'Inventory', `Updated inventory item ${p.sku} — ${p.name} (stock ${p.stock}, price ${p.sellingPrice})`);
    return `Updated ${p.name}`;
  });
}

export async function restockPart(partId: number, qty: number | string) {
  return runAction(async () => {
    await requirePermission('inventory', 'edit');
    const quantity = num(qty, 'Quantity', { min: 1, max: 100000, int: true });
    const pid = id(partId, 'Part');
    const res = await execute('UPDATE inventory_parts SET stock_qty = stock_qty + ? WHERE id = ?', [quantity, pid]);
    if (res.affectedRows === 0) throw new UserError('Part not found.');
    const [part] = await query<{ name: string; stock: number }>(
      'SELECT part_name AS name, stock_qty AS stock FROM inventory_parts WHERE id = ?',
      [pid],
    );
    await logActivity(undefined, 'Inventory', `Restocked +${quantity} units of ${part.name} (New stock: ${part.stock})`);
    return `Added +${quantity} units to ${part.name}`;
  });
}
