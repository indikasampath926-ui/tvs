// Warranty replacement lines on an invoice: Replacement Stock parts fitted to the bike free of charge.
// They never become invoice lines (no price, no retail stock change); the warranty_stock row is linked to the invoice
// and leaves the Replacement Stock pool (In Stock → Fitted).
import { execute, logActivity, query, type Db } from './db';
import { UserError } from './action-utils';
import { isoDate } from './format';
import type { InvoiceWarrantyPart } from './types';

/** Distinct positive ids from the form (at most 50). */
export function cleanWarrantyIds(raw: unknown): number[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new UserError('Invalid warranty parts.');
  const ids = [...new Set(raw.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) throw new UserError('Invalid warranty part.');
  if (ids.length > 50) throw new UserError('Too many warranty parts on one invoice.');
  return ids;
}

/**
 * Make the invoice's warranty parts exactly `ids`: new ones must be In Stock for this bike and become Fitted on the
 * invoice (out of Replacement Stock); parts no longer listed go back In Stock. Runs inside the invoice's transaction.
 */
export async function applyInvoiceWarrantyParts(
  conn: Db,
  inv: { id: number; number: string; bikeId: number | null; jobCardId: number | null },
  ids: number[],
): Promise<number> {
  let current: { id: number; ref: string }[];
  try {
    current = await query<{ id: number; ref: string }>('SELECT id, ref_number AS ref FROM warranty_stock WHERE invoice_id = ? FOR UPDATE', [inv.id], conn);
  } catch (err) {
    // Not migrated yet: bills without warranty parts still work.
    const code = (err as { code?: string }).code;
    if (!ids.length && (code === 'ER_BAD_FIELD_ERROR' || code === 'ER_NO_SUCH_TABLE')) return 0;
    if (code === 'ER_BAD_FIELD_ERROR') throw new UserError('Warranty parts on invoices need the database migration — ask an Admin to run it.');
    throw err;
  }
  const keep = new Set(ids);
  const removed = current.filter((c) => !keep.has(c.id));
  const added = ids.filter((i) => !current.some((c) => c.id === i));
  if (!added.length && !removed.length) return ids.length;
  if (added.length && !inv.bikeId) throw new UserError('Warranty parts can only be included on a bill for a bike.');

  if (added.length) {
    const rows = await query<{ id: number; ref: string; status: string; bikeId: number; invoiceId: number | null; name: string; qty: number }>(
      `SELECT id, ref_number AS ref, status, bike_id AS bikeId, invoice_id AS invoiceId, part_name AS name, qty
       FROM warranty_stock WHERE id IN (?) FOR UPDATE`,
      [added],
      conn,
    );
    if (rows.length !== added.length) throw new UserError('A selected warranty part no longer exists — reopen the invoice.');
    for (const r of rows) {
      if (Number(r.bikeId) !== inv.bikeId) throw new UserError(`${r.ref} is reserved for another bike — it can only be fitted to its claim bike.`);
      if (r.status !== 'In Stock' || r.invoiceId) throw new UserError(`${r.ref} (${r.name}) is no longer in Replacement Stock (${r.status}).`);
    }
    await execute(
      `UPDATE warranty_stock SET status = 'Fitted', closed_date = ?, invoice_id = ?, job_card_id = COALESCE(?, job_card_id) WHERE id IN (?)`,
      [isoDate(), inv.id, inv.jobCardId, added],
      conn,
    );
    await logActivity(
      conn,
      'Inventory',
      `Replacement stock ${rows.map((r) => `${r.ref} (${r.qty} × ${r.name})`).join(', ')} fitted free of charge on ${inv.number}`,
    );
  }
  if (removed.length) {
    await execute(
      `UPDATE warranty_stock SET status = 'In Stock', closed_date = NULL, invoice_id = NULL WHERE id IN (?)`,
      [removed.map((r) => r.id)],
      conn,
    );
    await logActivity(conn, 'Inventory', `Replacement stock ${removed.map((r) => r.ref).join(', ')} taken off ${inv.number} — back in Replacement Stock`);
  }
  return ids.length;
}

/** Warranty parts of some invoices (empty while the column isn't migrated). */
export async function warrantyPartsByInvoice(invoiceIds: number[], db?: Db): Promise<Map<number, InvoiceWarrantyPart[]>> {
  const out = new Map<number, InvoiceWarrantyPart[]>();
  if (!invoiceIds.length) return out;
  try {
    const rows = await query<InvoiceWarrantyPart & { invoiceId: number }>(
      `SELECT w.id, w.invoice_id AS invoiceId, w.ref_number AS refNumber, w.part_id AS partId, w.sku, w.part_name AS partName, w.qty,
              wc.claim_number AS claimNumber, COALESCE(wc.warranty_no, w.claim_no) AS warrantyNo
       FROM warranty_stock w LEFT JOIN warranty_claims wc ON wc.id = w.claim_id
       WHERE w.invoice_id IN (?) ORDER BY w.id`,
      [invoiceIds],
      db,
    );
    for (const { invoiceId, ...p } of rows) {
      if (!out.has(invoiceId)) out.set(invoiceId, []);
      out.get(invoiceId)!.push(p);
    }
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== 'ER_NO_SUCH_TABLE' && code !== 'ER_BAD_FIELD_ERROR') throw err;
  }
  return out;
}
