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
 * `importId` is the price list update record (startPriceListImport) the batch's counts are added to.
 */
export async function importParts(
  rows: Partial<ImportRow>[],
  opts: ImportOptions,
  firstLine = 2,
  fields: ImportKey[] = IMPORT_COLUMNS.map((c) => c.key),
  importId?: number,
) {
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
      if (importId) {
        const rec = await execute(
          "UPDATE price_list_imports SET rows_added = rows_added + ?, rows_updated = rows_updated + ? WHERE id = ? AND status = 'In progress'",
          [created, updated, id(importId, 'Price list update')],
          conn,
        );
        if (rec.affectedRows === 0) throw new UserError('This price list update is already finished — start the import again.');
      }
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
        `Imported inventory from file${importId ? ` (price list update #${importId})` : ''} (columns: SKU, ${columns}): ${summary}${updated && addStock && setFields.includes('stock') ? ' — stock added to existing' : ''}`,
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
  /** Not on the Spare Part form any more: left out = keep the part's current warranty. */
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
    const keepWarranty = input.warranty === undefined;
    const res = await execute(
      `UPDATE inventory_parts SET sku = ?, part_name = ?, category = ?, cost_price = ?, selling_price = ?,
              stock_qty = ?, min_stock_alert = ?${keepWarranty ? '' : ', warranty = ?'} WHERE id = ?`,
      [p.sku, p.name, p.category, p.costPrice, p.sellingPrice, p.stock, p.minStock, ...(keepWarranty ? [] : [p.warranty]), id(partId, 'Part')],
    );
    if (res.affectedRows === 0) throw new UserError('Part not found.');
    await logActivity(undefined, 'Inventory', `Updated inventory item ${p.sku} — ${p.name} (stock ${p.stock}, price ${p.sellingPrice})`);
    return `Updated ${p.name}`;
  });
}

/**
 * Delete one spare part. Past invoices, job cards, quotations and supplier bills keep their lines (their link to the part is cleared).
 * Not while the part is on a job card that is still open — its stock would no longer be taken off when the job is billed.
 */
export async function deletePart(partId: number) {
  return runAction(async () => {
    await requirePermission('inventory', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('inventory.deletePart', [partId]);
    if (held) return held;
    const pid = id(partId, 'Part');
    return withTransaction(async (conn) => {
      const [part] = await query<{ name: string; sku: string }>('SELECT part_name AS name, sku FROM inventory_parts WHERE id = ? FOR UPDATE', [pid], conn);
      if (!part) throw new UserError('Part not found — it may already have been deleted.');
      const open = await query<{ no: string }>(
        `SELECT DISTINCT j.job_number AS no FROM job_card_items i JOIN job_cards j ON j.id = i.job_card_id
          WHERE i.part_id = ? AND j.status <> 'Completed' LIMIT 5`,
        [pid],
        conn,
      );
      if (open.length)
        throw new UserError(`${part.name} is on open job card${open.length === 1 ? '' : 's'} ${open.map((o) => o.no).join(', ')} — remove it there (or finish the job) first.`);
      await execute('DELETE FROM inventory_parts WHERE id = ?', [pid], conn);
      await logActivity(conn, 'Inventory', `Deleted inventory item ${part.sku} — ${part.name}`);
      return `Deleted ${part.name}`;
    });
  });
}

/** Most parts one bulk delete request may hold (the screen sends a large selection in several requests). */
const MAX_BULK_DELETE = 1000;

/**
 * Delete several spare parts at once (the ticked rows). Parts on a job card that is still open are kept and named in the
 * message; the rest are deleted. Past invoices, job cards, quotations and supplier bills keep their lines.
 */
export async function deleteParts(partIds: number[]) {
  return runAction(async () => {
    await requirePermission('inventory', 'delete');
    if (!Array.isArray(partIds) || partIds.length === 0) throw new UserError('Tick the parts to delete first.');
    if (partIds.length > MAX_BULK_DELETE) throw new UserError(`Delete at most ${MAX_BULK_DELETE} parts per request.`);
    const ids = [...new Set(partIds.map((v) => id(v, 'Part')))];
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('inventory.deleteParts', [ids]);
    if (held) return held;
    return withTransaction(async (conn) => {
      const found = await query<{ id: number; name: string; sku: string }>(
        'SELECT id, part_name AS name, sku FROM inventory_parts WHERE id IN (?) FOR UPDATE',
        [ids],
        conn,
      );
      if (!found.length) throw new UserError('None of those parts exist any more — they may already have been deleted.');
      const busy = await query<{ id: number; name: string; no: string }>(
        `SELECT DISTINCT p.id, p.part_name AS name, j.job_number AS no
           FROM job_card_items i JOIN job_cards j ON j.id = i.job_card_id JOIN inventory_parts p ON p.id = i.part_id
          WHERE i.part_id IN (?) AND j.status <> 'Completed'`,
        [found.map((f) => f.id)],
        conn,
      );
      const keep = new Set(busy.map((b) => b.id));
      const del = found.filter((f) => !keep.has(f.id));
      if (del.length) await execute('DELETE FROM inventory_parts WHERE id IN (?)', [del.map((d) => d.id)], conn);
      if (del.length) {
        const names = del.slice(0, 20).map((d) => d.sku).join(', ');
        await logActivity(conn, 'Inventory', `Deleted ${del.length} inventory item${del.length === 1 ? '' : 's'}: ${names}${del.length > 20 ? ` and ${del.length - 20} more` : ''}`);
      }
      const kept = [...new Map(busy.map((b) => [b.id, b])).values()];
      const keptText = kept.length
        ? ` ${kept.length} kept — on open job cards: ${kept.slice(0, 5).map((b) => `${b.name} (${b.no})`).join(', ')}${kept.length > 5 ? ' …' : ''}.`
        : '';
      if (!del.length) throw new UserError(`Nothing deleted.${keptText} Remove them from those jobs (or finish the jobs) first.`);
      return `Deleted ${del.length} part${del.length === 1 ? '' : 's'}.${keptText}`;
    });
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
