import { execute, logActivity, query } from '@/lib/db';
import { UserError } from '@/lib/action-utils';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import { insertItems } from '@/lib/line-items';
import type { LineItem } from '@/lib/types';

type Conn = Parameters<typeof insertItems>[0];
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A job card that was invoiced and then moved back from "Completed" (e.g. to "In Progress") can take more parts / labor.
 * This copies the job card's items onto its existing invoice: invoice lines, totals, balance & status, and stock
 * (only the change in part quantities is deducted / returned). Payroll reads labour from the invoice lines, so it follows.
 * Does nothing if the job card has no invoice.
 */
export async function syncJobInvoice(conn: Conn, jobId: number, opts: { discount?: number } = {}) {
  const [inv] = await query<{ id: number; num: string; discount: number; paid: number; dueDate: string | null; status: string }>(
    `SELECT id, invoice_number AS num, discount, paid_amount AS paid, DATE_FORMAT(due_date, '%Y-%m-%d') AS dueDate, status
     FROM invoices WHERE job_card_id = ? FOR UPDATE`,
    [jobId],
    conn,
  );
  if (!inv) return null;

  let items = await query<LineItem>(
    `SELECT item_type AS type, part_id AS partId, staff_id AS staffId, description AS name, quantity AS qty, unit_price AS unitPrice, discount
     FROM job_card_items WHERE job_card_id = ? ORDER BY id`,
    [jobId],
    conn,
  );
  // Warranty snapshot, as when the invoice was issued.
  const partIds = items.filter((i) => i.type === 'part' && i.partId).map((i) => i.partId);
  if (partIds.length) {
    const w = await query<{ id: number; warranty: string | null }>('SELECT id, warranty FROM inventory_parts WHERE id IN (?)', [partIds], conn);
    const byId = new Map(w.map((r) => [r.id, r.warranty]));
    items = items.map((i) => (i.type === 'part' && i.partId ? { ...i, warranty: byId.get(i.partId) ?? null } : i));
  }

  const subtotal = calcItemsSubtotal(items);
  if (opts.discount !== undefined && opts.discount > subtotal) throw new UserError('Discount cannot exceed the subtotal.');
  const discount = opts.discount ?? Math.min(Number(inv.discount) || 0, subtotal);
  const total = round2(subtotal - discount);
  const paid = round2(Number(inv.paid) || 0);
  if (paid > total) throw new UserError(`${inv.num}: ${formatLKR(paid)} is already paid — the bill can't go below that (${formatLKR(total)}).`);

  // Stock: deduct only what changed since the last bill.
  const oldParts = await query<{ partId: number; qty: number }>(
    `SELECT part_id AS partId, SUM(quantity) AS qty FROM invoice_items WHERE invoice_id = ? AND item_type = 'part' AND part_id IS NOT NULL GROUP BY part_id`,
    [inv.id],
    conn,
  );
  const diff = new Map<number, number>();
  for (const p of oldParts) diff.set(p.partId, -Number(p.qty));
  for (const i of items) if (i.type === 'part' && i.partId) diff.set(i.partId, (diff.get(i.partId) ?? 0) + Number(i.qty));
  const more = [...diff].filter(([, d]) => d > 0);
  if (more.length) {
    const rows = await query<{ id: number; name: string; stock: number }>(
      'SELECT id, part_name AS name, stock_qty AS stock FROM inventory_parts WHERE id IN (?) FOR UPDATE',
      [more.map(([pid]) => pid)],
      conn,
    );
    for (const r of rows) {
      const extra = diff.get(r.id) ?? 0;
      if (extra > Number(r.stock))
        throw new UserError(
          Number(r.stock) <= 0 ? `${r.name} is out of stock — it can't be added to ${inv.num}.` : `Only ${r.stock} more of ${r.name} in stock.`,
        );
    }
  }
  for (const [partId, d] of diff) {
    if (d !== 0) await execute('UPDATE inventory_parts SET stock_qty = GREATEST(stock_qty - ?, 0) WHERE id = ?', [d, partId], conn);
  }

  await execute('DELETE FROM invoice_items WHERE invoice_id = ?', [inv.id], conn);
  await insertItems(conn, 'invoice_items', 'invoice_id', inv.id, items);
  await execute('UPDATE invoices SET subtotal = ?, discount = ?, total_amount = ? WHERE id = ?', [subtotal, discount, total, inv.id], conn);
  const status = await settleInvoice(conn, inv.id);
  await logActivity(conn, 'Billing & Credit', `Updated ${inv.num} from its job card (${items.length} items, ${formatLKR(total)} • ${status})`);
  return { id: inv.id, num: inv.num };
}

/** Recalculate an invoice's status, payment method and due date from its total and what has been paid. */
export async function settleInvoice(conn: Conn, invoiceId: number) {
  const [inv] = await query<{ total: number; paid: number; status: string; dueDate: string }>(
    `SELECT total_amount AS total, paid_amount AS paid, status, DATE_FORMAT(due_date, '%Y-%m-%d') AS dueDate FROM invoices WHERE id = ?`,
    [invoiceId],
    conn,
  );
  const paid = round2(Number(inv.paid) || 0);
  const balance = round2(Number(inv.total) - paid);
  const methods = await query<{ method: string }>('SELECT DISTINCT payment_method AS method FROM invoice_payments WHERE invoice_id = ?', [invoiceId], conn);
  const method = balance > 0 ? 'Credit' : methods.length === 1 ? methods[0].method : 'Split';
  const status = balance <= 0 ? 'Paid' : paid > 0 ? 'Partial Credit' : 'Unpaid Credit';
  // A bill that was fully paid and now has a balance gets a fresh 14-day due date.
  const dueDate = balance > 0 && inv.status === 'Paid' ? isoDate(14) : inv.dueDate;
  await execute('UPDATE invoices SET payment_method = ?, status = ?, due_date = ? WHERE id = ?', [method, status, dueDate, invoiceId], conn);
  return status;
}
