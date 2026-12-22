'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, num, runAction, text } from '@/lib/action-utils';
import {
  DEFAULT_CATEGORY,
  DEFAULT_MIN_STOCK,
  IMPORT_BATCH_ROWS,
  IMPORT_COLUMNS,
  checkRow,
  labelOf,
  planRow,
  type ColumnMap,
  type ImportKey,
  type ImportRow,
} from '@/lib/inventory-import';
import { holdForApproval } from '@/lib/approvals';

export interface ImportOptions {
  /** What to do when a SKU already exists in inventory. */
  existing: 'update' | 'skip';
  /** For existing SKUs being updated: replace the stock count or add to it. */
  stockMode: 'replace' | 'add';
}

/** Database column of each import field. */
const DB_COLUMN: Record<Exclude<ImportKey, 'sku'>, { col: string; cast: string }> = {
  name: { col: 'part_name', cast: 'CHAR(150)' },
  category: { col: 'category', cast: 'CHAR(60)' },
  costPrice: { col: 'cost_price', cast: 'DECIMAL(12,2)' },
  sellingPrice: { col: 'selling_price', cast: 'DECIMAL(12,2)' },
  stock: { col: 'stock_qty', cast: 'SIGNED' },
  minStock: { col: 'min_stock_alert', cast: 'SIGNED' },
  warranty: { col: 'warranty', cast: 'CHAR(50)' },
};

/**
 * Import parts by SKU from a CSV/Excel file whose columns were mapped in the import screen (any combination; only SKU is required).
 * `fields` are the mapped fields. For a SKU already in inventory only those fields change, and an empty cell leaves its value as
 * it is — so a file of SKU + Selling Price updates only prices, SKU + Stock Qty only stock. A SKU not in inventory is created
 * only when the file gives Part Name, Cost Price and Selling Price; otherwise it is skipped.
 * A large file is sent in batches of IMPORT_BATCH_ROWS; each batch is all-or-nothing. `firstLine` is the file row of rows[0].
 */
export async function importParts(rows: Partial<ImportRow>[], opts: ImportOptions, firstLine = 2, fields: ImportKey[] = IMPORT_COLUMNS.map((c) => c.key)) {
  return runAction(async () => {
    await requirePermission('inventory', 'add');
    if (!Array.isArray(rows) || rows.length === 0) throw new UserError('The file has no rows to import.');
    if (rows.length > IMPORT_BATCH_ROWS) throw new UserError(`Send at most ${IMPORT_BATCH_ROWS} rows per request.`);
    const line0 = Number.isInteger(firstLine) && firstLine >= 2 ? firstLine : 2;
    const existingMode = opts?.existing === 'skip' ? 'skip' : 'update';
    const addStock = opts?.stockMode === 'add';
    const allKeys = IMPORT_COLUMNS.map((c) => c.key) as ImportKey[];
    const mapped = allKeys.filter((k) => Array.isArray(fields) && fields.includes(k));
    if (!mapped.includes('sku')) throw new UserError('Map a column to SKU — it is how parts are matched.');

    // Re-validate on the server with the same rules the preview used (only the mapped fields are read).
    const map = Object.fromEntries(mapped.map((k, i) => [k, i])) as ColumnMap;
    const seen = new Set<string>();
    const clean = rows.map((r, i) => {
      const checked = checkRow(mapped.map((k) => r?.[k] ?? ''), map, line0 + i);
      if (checked.errors.length) throw new UserError(`Row ${line0 + i}: ${checked.errors.join(', ')}`);
      if (seen.has(checked.row.sku)) throw new UserError(`Row ${line0 + i}: duplicate SKU ${checked.row.sku}`);
      seen.add(checked.row.sku);
      return { ...checked, line: line0 + i };
    });

    return withTransaction(async (conn) => {
      const existing = new Set<string>();
      for (let i = 0; i < clean.length; i += 1000) {
        const found = await query<{ sku: string }>('SELECT sku FROM inventory_parts WHERE sku IN (?)', [clean.slice(i, i + 1000).map((r) => r.row.sku)], conn);
        found.forEach((f) => existing.add(f.sku.toUpperCase()));
      }
      const plans = clean.map((c) => ({ ...c, ...planRow(c.row, existing.has(c.row.sku), mapped) }));
      const bad = plans.find((p) => p.action === 'error');
      if (bad) throw new UserError(`Row ${bad.line}: ${bad.errors.join(', ')}`);

      // New parts: the mapped values, defaults for the rest.
      const toCreate = plans.filter((p) => p.action === 'create').map((p) => p.row);
      for (let i = 0; i < toCreate.length; i += 500) {
        await execute(
          'INSERT INTO inventory_parts (sku, part_name, category, cost_price, selling_price, stock_qty, min_stock_alert, warranty) VALUES ?',
          [
            toCreate
              .slice(i, i + 500)
              .map((r) => [r.sku, r.name, r.category ?? DEFAULT_CATEGORY, r.costPrice, r.sellingPrice, r.stock ?? 0, r.minStock ?? DEFAULT_MIN_STOCK, r.warranty]),
          ],
          conn,
        );
      }

      // Existing parts: only the mapped fields, and only where the cell had a value (NULL = keep the current value).
      const toUpdate = existingMode === 'update' ? plans.filter((p) => p.action === 'update').map((p) => p.row) : [];
      const setFields = mapped.filter((k): k is Exclude<ImportKey, 'sku'> => k !== 'sku');
      if (toUpdate.length && setFields.length) {
        const sets = setFields.map((k) => {
          const { col } = DB_COLUMN[k];
          if (k === 'stock' && addStock) return `p.stock_qty = p.stock_qty + COALESCE(v.stock, 0)`;
          return `p.${col} = COALESCE(v.${k}, p.${col})`;
        });
        for (let i = 0; i < toUpdate.length; i += 500) {
          const chunk = toUpdate.slice(i, i + 500);
          // One UPDATE per chunk, joined to the file's rows (typed with CAST so empty cells stay NULL).
          const select = `SELECT CAST(? AS CHAR(40)) AS sku, ${setFields.map((k) => `CAST(? AS ${DB_COLUMN[k].cast}) AS ${k}`).join(', ')}`;
          await execute(
            `UPDATE inventory_parts p JOIN (${chunk.map(() => select).join(' UNION ALL ')}) v ON v.sku = p.sku SET ${sets.join(', ')}`,
            chunk.flatMap((r) => [r.sku, ...setFields.map((k) => r[k])]),
            conn,
          );
        }
      }

      const created = toCreate.length;
      const updated = toUpdate.length;
      const skippedExisting = existingMode === 'skip' ? plans.filter((p) => p.action === 'update').length : 0;
      const notFound = plans.filter((p) => p.action === 'not-found').length;
      const unchanged = plans.filter((p) => p.action === 'unchanged').length;
      const columns = setFields.map(labelOf).join(', ') || 'none';
      const summary = [
        `${created} added`,
        `${updated} updated`,
        skippedExisting && `${skippedExisting} skipped (already existed)`,
        notFound && `${notFound} skipped (SKU not in inventory)`,
        unchanged && `${unchanged} unchanged (empty cells)`,
      ]
        .filter(Boolean)
        .join(', ');
      await logActivity(
        conn,
        'Inventory',
        `Imported inventory from file (columns: SKU, ${columns}): ${summary}${updated && addStock && setFields.includes('stock') ? ' — stock added to existing' : ''}`,
      );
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
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('inventory.updatePart', [partId, input]);
    if (held) return held;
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
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('inventory.restockPart', [partId, qty]);
    if (held) return held;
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
