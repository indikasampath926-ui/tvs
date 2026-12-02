'use server';

import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR, isoDate } from '@/lib/format';
import type { PayStatus, PurchasePayType } from '@/lib/types';

// Kept here (not imported as values) so these server actions never depend on another module's runtime values.
const PAY_TYPES: readonly PurchasePayType[] = ['Cash', 'Credit', 'Cheque'];
const STATUSES: readonly PayStatus[] = ['Pending', 'In Progress', 'Done'];

export interface PurchaseInput {
  supplierId: number;
  billNo?: string;
  billDate: string;
  items: { partId: number; qty: number | string; unitCost: number | string }[];
  paymentType: PurchasePayType;
  /** Credit: pay-by date. Cheque: date written on the cheque. */
  dueDate?: string;
  chequeNo?: string;
  chequeBank?: string;
  status?: PayStatus;
  note?: string;
}

/** Save a supplier invoice: adds the parts to stock (and updates their cost price). */
export async function createPurchaseInvoice(input: PurchaseInput) {
  return runAction(async () => {
    const supplierId = id(input.supplierId, 'Supplier');
    const billNo = text(input.billNo, 'Supplier bill no', { max: 50 }) || null;
    const billDate = dateStr(input.billDate, 'Bill date');
    const paymentType = oneOf(input.paymentType, PAY_TYPES, 'payment type');
    const note = text(input.note, 'Note', { max: 255 }) || null;
    if (!Array.isArray(input.items) || input.items.length === 0) throw new UserError('Add at least one spare part.');
    if (input.items.length > 100) throw new UserError('Too many lines.');

    let dueDate: string | null = null;
    let chequeNo: string | null = null;
    let chequeBank: string | null = null;
    if (paymentType === 'Credit') dueDate = input.dueDate ? dateStr(input.dueDate, 'Credit due date') : null;
    if (paymentType === 'Cheque') {
      chequeNo = text(input.chequeNo, 'Cheque no', { required: true, max: 50 });
      chequeBank = text(input.chequeBank, 'Bank', { max: 80 }) || null;
      dueDate = dateStr(input.dueDate, 'Cheque date');
    }
    // Cash is paid on the spot; credit/cheque start Pending unless chosen otherwise.
    const status: PayStatus = paymentType === 'Cash' ? 'Done' : input.status ? oneOf(input.status, STATUSES, 'status') : 'Pending';

    return withTransaction(async (conn) => {
      const [sup] = await query<{ name: string }>('SELECT name FROM suppliers WHERE id = ?', [supplierId], conn);
      if (!sup) throw new UserError('Supplier not found.');

      const partIds = input.items.map((i) => id(i.partId, 'Spare part'));
      const parts = await query<{ id: number; name: string }>('SELECT id, part_name AS name FROM inventory_parts WHERE id IN (?)', [partIds], conn);
      const byId = new Map(parts.map((p) => [p.id, p.name]));
      const lines = input.items.map((i) => {
        const partId = id(i.partId, 'Spare part');
        const name = byId.get(partId);
        if (!name) throw new UserError('A selected spare part no longer exists.');
        return { partId, name, qty: num(i.qty, `Quantity for ${name}`, { min: 1, max: 99999, int: true }), unitCost: num(i.unitCost, `Unit cost for ${name}`, { min: 0 }) };
      });
      const total = Math.round(lines.reduce((s, l) => s + l.qty * l.unitCost, 0) * 100) / 100;

      const res = await execute(
        `INSERT INTO purchase_invoices (supplier_id, bill_no, bill_date, total, payment_type, due_date, cheque_no, cheque_bank, status, paid_date, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [supplierId, billNo, billDate, total, paymentType, dueDate, chequeNo, chequeBank, status, status === 'Done' ? (paymentType === 'Cash' ? billDate : isoDate()) : null, note],
        conn,
      );
      await execute(
        'INSERT INTO purchase_invoice_items (purchase_id, part_id, description, quantity, unit_cost) VALUES ?',
        [lines.map((l) => [res.insertId, l.partId, l.name, l.qty, l.unitCost])],
        conn,
      );
      // Stock in: add the quantities and record the latest cost price.
      for (const l of lines) {
        await execute('UPDATE inventory_parts SET stock_qty = stock_qty + ?, cost_price = ? WHERE id = ?', [l.qty, l.unitCost, l.partId], conn);
      }
      await logActivity(
        conn,
        'Purchases',
        `Supplier invoice${billNo ? ` ${billNo}` : ''} from ${sup.name}: ${lines.reduce((s, l) => s + l.qty, 0)} parts, ${formatLKR(total)} (${paymentType}${paymentType === 'Cheque' ? ` #${chequeNo}` : ''} • ${status})`,
      );
      return `Supplier invoice saved — ${lines.length} part line${lines.length === 1 ? '' : 's'} added to stock`;
    });
  });
}

/** Change a supplier invoice's payment status (Done records today as the paid date). */
export async function setPurchaseStatus(purchaseId: number, status: PayStatus) {
  return runAction(async () => {
    const pid = id(purchaseId, 'Supplier invoice');
    const st = oneOf(status, STATUSES, 'status');
    const [p] = await query<{ billNo: string | null; supplier: string; type: string }>(
      'SELECT pi.bill_no AS billNo, s.name AS supplier, pi.payment_type AS type FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id WHERE pi.id = ?',
      [pid],
    );
    if (!p) throw new UserError('Supplier invoice not found.');
    await execute(
      `UPDATE purchase_invoices SET status = ?, paid_date = ${st === 'Done' ? 'COALESCE(paid_date, CURDATE())' : 'NULL'} WHERE id = ?`,
      [st, pid],
    );
    await logActivity(undefined, 'Purchases', `${p.supplier} invoice${p.billNo ? ` ${p.billNo}` : ''} (${p.type}) marked ${st}`);
    return `Marked ${st}`;
  });
}
