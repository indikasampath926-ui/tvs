'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR, isoDate } from '@/lib/format';
import type { PayStatus, PurchasePayType, SupplierPayMethod } from '@/lib/types';

// Kept here (not imported as values) so these server actions never depend on another module's runtime values.
const PAY_TYPES: readonly PurchasePayType[] = ['Cash', 'Credit', 'Cheque'];
const PAY_METHODS: readonly SupplierPayMethod[] = ['Cash', 'Bank Transfer', 'Cheque'];

export interface PurchaseInput {
  supplierId: number;
  /** Supplier's invoice no. */
  billNo?: string;
  billDate: string;
  /** Credit period in days. */
  creditDays?: number | string;
  deliveryDate?: string;
  /** CO no on the supplier bill. */
  orderNo?: string;
  /** unitCost = unit price on the bill; discount = line discount (LKR). */
  /** partId for a part in Spare Parts, or newPart to create it (Item No, description, category, selling price). */
  items: {
    partId?: number;
    newPart?: { sku: string; name: string; category: string; sellingPrice: number | string };
    qty: number | string;
    unitCost: number | string;
    discount?: number | string;
  }[];
  paymentType: PurchasePayType;
  /** Credit: pay-by date. Cheque: date written on the cheque. */
  dueDate?: string;
  chequeNo?: string;
  chequeBank?: string;
  status?: PayStatus;
  note?: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Save a supplier invoice: adds the parts to stock and sets each part's cost price to its net unit cost. */
export async function createPurchaseInvoice(input: PurchaseInput) {
  return runAction(async () => {
    await requirePermission('inventory', 'add');
    const supplierId = id(input.supplierId, 'Supplier');
    const billNo = text(input.billNo, 'Invoice no', { max: 50 }) || null;
    const billDate = dateStr(input.billDate, 'Invoice date');
    const creditDays =
      input.creditDays === undefined || input.creditDays === '' ? null : num(input.creditDays, 'Credit period', { min: 0, max: 365, int: true });
    const deliveryDate = input.deliveryDate ? dateStr(input.deliveryDate, 'Delivery date') : null;
    const orderNo = text(input.orderNo, 'CO no', { max: 50 }) || null;
    const paymentType = oneOf(input.paymentType, PAY_TYPES, 'payment type');
    const note = text(input.note, 'Note', { max: 255 }) || null;
    if (!Array.isArray(input.items) || input.items.length === 0) throw new UserError('Add at least one spare part.');
    if (input.items.length > 100) throw new UserError('Too many lines.');

    let dueDate: string | null = null;
    let chequeNo: string | null = null;
    let chequeBank: string | null = null;
    if (paymentType === 'Credit')
      dueDate = input.dueDate ? dateStr(input.dueDate, 'Due date') : creditDays !== null ? isoDate(creditDays, new Date(`${billDate}T12:00:00`)) : null;
    if (paymentType === 'Cheque') {
      chequeNo = text(input.chequeNo, 'Cheque no', { required: true, max: 50 });
      chequeBank = text(input.chequeBank, 'Bank', { max: 80 }) || null;
      dueDate = dateStr(input.dueDate, 'Cheque date');
    }
    // Cash is paid on the spot; credit / cheque bills start unpaid and are paid with "Pay" (Cash Ledger or Supplier Invoices).
    const status: PayStatus = paymentType === 'Cash' ? 'Done' : 'Pending';

    return withTransaction(async (conn) => {
      const [sup] = await query<{ name: string }>('SELECT name FROM suppliers WHERE id = ?', [supplierId], conn);
      if (!sup) throw new UserError('Supplier not found.');

      // Items not in Spare Parts yet are created first (stock 0; the purchase below adds the quantity).
      const newSkus = new Set<string>();
      for (const i of input.items) {
        if (!i.newPart) continue;
        const sku = text(i.newPart.sku, 'Item no', { required: true, max: 40 }).toUpperCase();
        const pname = text(i.newPart.name, 'Description', { required: true, max: 150 });
        const category = text(i.newPart.category, 'Category', { required: true, max: 60 });
        const sellingPrice = num(i.newPart.sellingPrice, `Selling price for ${pname}`, { min: 0 });
        if (newSkus.has(sku)) throw new UserError(`Item no ${sku} is entered twice.`);
        newSkus.add(sku);
        const [dup] = await query<{ name: string }>('SELECT part_name AS name FROM inventory_parts WHERE sku = ?', [sku], conn);
        if (dup) throw new UserError(`Item no ${sku} already exists (${dup.name}) — pick it from the part search instead.`);
        const ins = await execute(
          `INSERT INTO inventory_parts (sku, part_name, category, cost_price, selling_price, stock_qty, min_stock_alert)
           VALUES (?, ?, ?, 0, ?, 0, 5)`,
          [sku, pname, category, sellingPrice],
          conn,
        );
        i.partId = ins.insertId;
        await logActivity(conn, 'Inventory', `Added new inventory item from supplier invoice: ${pname} (${sku})`);
      }

      const partIds = input.items.map((i) => id(i.partId, 'Spare part'));
      const parts = await query<{ id: number; name: string }>('SELECT id, part_name AS name FROM inventory_parts WHERE id IN (?)', [partIds], conn);
      const byId = new Map(parts.map((p) => [p.id, p.name]));
      const lines = input.items.map((i) => {
        const partId = id(i.partId, 'Spare part');
        const name = byId.get(partId);
        if (!name) throw new UserError('A selected spare part no longer exists.');
        const qty = num(i.qty, `Quantity for ${name}`, { min: 1, max: 99999, int: true });
        const unitCost = num(i.unitCost, `Unit price for ${name}`, { min: 0 });
        const discount = num(i.discount || 0, `Discount for ${name}`, { min: 0 });
        if (discount > qty * unitCost) throw new UserError(`Discount on ${name} is more than its value.`);
        return { partId, name, qty, unitCost, discount, value: round2(qty * unitCost - discount) };
      });
      const total = round2(lines.reduce((s, l) => s + l.value, 0));

      const res = await execute(
        `INSERT INTO purchase_invoices (supplier_id, bill_no, bill_date, credit_days, delivery_date, order_no, total, paid_amount, payment_type, due_date,
                                        cheque_no, cheque_bank, status, paid_date, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          supplierId,
          billNo,
          billDate,
          creditDays,
          deliveryDate,
          orderNo,
          total,
          paymentType === 'Cash' ? total : 0,
          paymentType,
          dueDate,
          chequeNo,
          chequeBank,
          status,
          paymentType === 'Cash' ? billDate : null,
          note,
        ],
        conn,
      );
      // A cash bill is paid in cash on the bill date (shows in the Cash Ledger that day).
      if (paymentType === 'Cash' && total > 0) {
        await execute(
          `INSERT INTO purchase_payments (purchase_id, pay_date, amount, method, note) VALUES (?, ?, ?, 'Cash', 'Paid with the bill')`,
          [res.insertId, billDate, total],
          conn,
        );
      }
      await execute(
        'INSERT INTO purchase_invoice_items (purchase_id, part_id, description, quantity, unit_cost, discount) VALUES ?',
        [lines.map((l) => [res.insertId, l.partId, l.name, l.qty, l.unitCost, l.discount])],
        conn,
      );
      // Stock in: add the quantities; cost price = what one unit really cost after the discount.
      for (const l of lines) {
        await execute('UPDATE inventory_parts SET stock_qty = stock_qty + ?, cost_price = ? WHERE id = ?', [l.qty, round2(l.value / l.qty), l.partId], conn);
      }
      await logActivity(
        conn,
        'Purchases',
        `Supplier invoice${billNo ? ` ${billNo}` : ''} from ${sup.name}: ${lines.reduce((s, l) => s + l.qty, 0)} parts, ${formatLKR(total)} (${paymentType}${paymentType === 'Cheque' ? ` #${chequeNo}` : ''}${creditDays !== null ? ` • ${creditDays} days` : ''} • ${status})`,
      );
      return `Supplier invoice saved — ${lines.length} part line${lines.length === 1 ? '' : 's'} added to stock`;
    });
  });
}

/** After payments change: paid amount, status (Pending → In Progress → Done) and paid date from the payments. */
async function refreshPurchase(conn: Parameters<typeof execute>[2], purchaseId: number) {
  await execute(
    `UPDATE purchase_invoices pi
        JOIN (SELECT COALESCE(SUM(amount), 0) AS paid, MAX(pay_date) AS last FROM purchase_payments WHERE purchase_id = ?) x
     SET pi.paid_amount = x.paid,
         pi.status = IF(x.paid >= pi.total, 'Done', IF(x.paid > 0, 'In Progress', 'Pending')),
         pi.paid_date = IF(x.paid >= pi.total, x.last, NULL)
     WHERE pi.id = ?`,
    [purchaseId, purchaseId],
    conn,
  );
}

export interface SupplierPaymentInput {
  amount: number | string;
  method: SupplierPayMethod;
  date: string;
  chequeNo?: string;
  note?: string;
}

/** Pay a supplier bill (all or part). Cash payments are taken out of the Cash Ledger on that date; bank / cheque are not. */
export async function recordSupplierPayment(purchaseId: number, input: SupplierPaymentInput) {
  return runAction(async () => {
    await requirePermission('inventory', 'edit');
    const pid = id(purchaseId, 'Supplier invoice');
    const method = oneOf(input.method, PAY_METHODS, 'payment method');
    const date = dateStr(input.date, 'Payment date');
    if (date > isoDate()) throw new UserError('The payment date cannot be in the future.');
    const chequeNo = method === 'Cheque' ? text(input.chequeNo, 'Cheque no', { required: true, max: 50 }) : null;
    const note = text(input.note, 'Note', { max: 255 }) || null;
    const amount = round2(num(input.amount, 'Amount', { min: 0.01 }));

    return withTransaction(async (conn) => {
      const [p] = await query<{ billNo: string | null; supplier: string; total: number; paid: number }>(
        `SELECT pi.bill_no AS billNo, s.name AS supplier, pi.total, pi.paid_amount AS paid
         FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id WHERE pi.id = ? FOR UPDATE`,
        [pid],
        conn,
      );
      if (!p) throw new UserError('Supplier invoice not found.');
      const balance = round2(Number(p.total) - Number(p.paid));
      if (balance <= 0) throw new UserError('This bill is already fully paid.');
      if (amount > balance) throw new UserError(`Amount (${formatLKR(amount)}) is more than the balance (${formatLKR(balance)}).`);
      await execute(
        'INSERT INTO purchase_payments (purchase_id, pay_date, amount, method, cheque_no, note) VALUES (?, ?, ?, ?, ?, ?)',
        [pid, date, amount, method, chequeNo, note],
        conn,
      );
      await refreshPurchase(conn, pid);
      const left = round2(balance - amount);
      await logActivity(
        conn,
        'Purchases',
        `Paid ${formatLKR(amount)} (${method}${chequeNo ? ` #${chequeNo}` : ''}) to ${p.supplier}${p.billNo ? ` for invoice ${p.billNo}` : ''}${left > 0 ? ` • balance ${formatLKR(left)}` : ' • fully paid'}`,
      );
      return `${formatLKR(amount)} paid to ${p.supplier}${left > 0 ? ` — balance ${formatLKR(left)}` : ' — bill fully paid'}`;
    });
  });
}

/** Undo a supplier payment entered by mistake (the Cash Ledger is corrected too). */
export async function deleteSupplierPayment(paymentId: number) {
  return runAction(async () => {
    await requirePermission('inventory', 'edit');
    return withTransaction(async (conn) => {
      const [pp] = await query<{ purchaseId: number; amount: number; method: string; supplier: string; type: string }>(
        `SELECT pp.purchase_id AS purchaseId, pp.amount, pp.method, s.name AS supplier, pi.payment_type AS type
         FROM purchase_payments pp JOIN purchase_invoices pi ON pi.id = pp.purchase_id JOIN suppliers s ON s.id = pi.supplier_id WHERE pp.id = ?`,
        [id(paymentId, 'Payment')],
        conn,
      );
      if (!pp) throw new UserError('Payment not found.');
      if (pp.type === 'Cash') throw new UserError('This is a cash bill paid on the spot — its payment cannot be removed.');
      await execute('DELETE FROM purchase_payments WHERE id = ?', [paymentId], conn);
      await refreshPurchase(conn, pp.purchaseId);
      await logActivity(conn, 'Purchases', `Removed ${pp.method} payment of ${formatLKR(Number(pp.amount))} to ${pp.supplier}`);
      return 'Payment removed';
    });
  });
}
