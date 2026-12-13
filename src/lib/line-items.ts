import type mysql from 'mysql2/promise';
import { execute, query, type Db } from './db';
import { UserError, num, text } from './action-utils';
import type { LineItem } from './types';

/**
 * Validates line items sent from the browser. Part items are re-priced from
 * inventory unless `allowPriceOverride` is set (e.g. a negotiated POS price).
 */
export async function sanitizeItems(raw: unknown, db: Db, { allowPriceOverride = false, allowEmpty = false } = {}): Promise<LineItem[]> {
  if (!Array.isArray(raw)) throw new UserError('Invalid line items.');
  if (!allowEmpty && raw.length === 0) throw new UserError('Add at least one part or labor item.');
  if (raw.length > 100) throw new UserError('Too many line items.');

  const partIds = raw
    .filter((r) => r && r.type === 'part')
    .map((r) => Number(r.partId))
    .filter(Number.isInteger);
  const parts = partIds.length
    ? await query<{ id: number; name: string; price: number }>(
        'SELECT id, part_name AS name, selling_price AS price FROM inventory_parts WHERE id IN (?)',
        [partIds],
        db,
      )
    : [];
  const partMap = new Map(parts.map((p) => [p.id, p]));

  // Lines may name a staff member (labour: for payroll; parts: entered by Employee No.); only existing staff are kept.
  const staffIds = raw
    .filter((r) => r && r.staffId)
    .map((r) => Number(r.staffId))
    .filter(Number.isInteger);
  const staffSet = new Set(staffIds.length ? (await query<{ id: number }>('SELECT id FROM staff WHERE id IN (?)', [staffIds], db)).map((s) => s.id) : []);

  return raw.map((r): LineItem => {
    const qty = num(r?.qty, 'Quantity', { min: 1, max: 9999, int: true });
    if (r?.type === 'part') {
      const part = partMap.get(Number(r.partId));
      if (!part) throw new UserError('A selected spare part no longer exists in inventory.');
      const unitPrice = allowPriceOverride ? num(r.unitPrice, 'Unit price', { min: 0 }) : part.price;
      const staffId = staffSet.has(Number(r.staffId)) ? Number(r.staffId) : null;
      return { type: 'part', partId: part.id, staffId, name: part.name, qty, unitPrice, discount: lineDiscount(r, qty, unitPrice, part.name) };
    }
    if (r?.type === 'labor') {
      const name = text(r.name, 'Labor description', { required: true, max: 150 });
      const unitPrice = num(r.unitPrice, 'Labor charge', { min: 0 });
      const staffId = staffSet.has(Number(r.staffId)) ? Number(r.staffId) : null;
      return { type: 'labor', partId: null, staffId, name, qty, unitPrice, discount: lineDiscount(r, qty, unitPrice, name) };
    }
    throw new UserError('Invalid line item type.');
  });
}

function lineDiscount(r: { discount?: unknown }, qty: number, unitPrice: number, name: string): number {
  const d = num(r?.discount || 0, 'Line discount', { min: 0 });
  if (d > qty * unitPrice) throw new UserError(`Discount on "${name}" cannot exceed its amount.`);
  return d;
}

export async function insertItems(
  conn: mysql.PoolConnection,
  table: 'job_card_items' | 'quotation_items' | 'invoice_items',
  fk: 'job_card_id' | 'quotation_id' | 'invoice_id',
  parentId: number,
  items: LineItem[],
) {
  if (items.length === 0) return;
  // Only invoice lines keep a warranty snapshot.
  const withWarranty = table === 'invoice_items';
  await execute(
    `INSERT INTO ${table} (${fk}, item_type, part_id, staff_id, description, quantity, unit_price, discount${withWarranty ? ', warranty' : ''}) VALUES ?`,
    [
      items.map((i) => [
        parentId,
        i.type,
        i.partId,
        i.staffId ?? null,
        i.name,
        i.qty,
        i.unitPrice,
        i.discount ?? 0,
        ...(withWarranty ? [i.warranty ?? null] : []),
      ]),
    ],
    conn,
  );
}
