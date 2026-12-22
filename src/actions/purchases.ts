'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR, isoDate } from '@/lib/format';
import { refreshPurchase, removeSupplierPayment } from '@/lib/supplier-payments';
import type { ChequeStatus, PayStatus, PurchasePayType, SupplierPayMethod } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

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
    /** New selling price for the part (unit cost + profit margin); left as it was when not given. */
    sellingPrice?: number | string | null;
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

type Conn = Parameters<typeof execute>[2];

/** Check the bill details (supplier, dates, payment type …) typed on the form. */
function readHeader(input: PurchaseInput) {
  const supplierId = id(input.supplierId, 'Supplier');
  const billNo = text(input.billNo, 'Invoice no', { max: 50 }) || null;
  const billDate = dateStr(input.billDate, 'Invoice date');
  const creditDays = input.creditDays === undefined || input.creditDays === '' ? null : num(input.creditDays, 'Credit period', { min: 0, max: 365, int: true });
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
  return { supplierId, billNo, billDate, creditDays, deliveryDate, orderNo, paymentType, note, dueDate, chequeNo, chequeBank };
}

/** Create any new items in Spare Parts, then check every line (qty, price, discount). */
async function readLines(conn: Conn, input: PurchaseInput) {
  // Items not in Spare Parts yet are created first (stock 0; the purchase adds the quantity).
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
  return input.items.map((i) => {
    const partId = id(i.partId, 'Spare part');
    const name = byId.get(partId);
    if (!name) throw new UserError('A selected spare part no longer exists.');
    const qty = num(i.qty, `Quantity for ${name}`, { min: 1, max: 99999, int: true });
    const unitCost = num(i.unitCost, `Unit price for ${name}`, { min: 0 });
    const discount = num(i.discount || 0, `Discount for ${name}`, { min: 0 });
    if (discount > qty * unitCost) throw new UserError(`Discount on ${name} is more than its value.`);
    const sellingPrice =
      i.sellingPrice === undefined || i.sellingPrice === null || i.sellingPrice === ''
        ? null
        : round2(num(i.sellingPrice, `Unit price for ${name}`, { min: 0 }));
    return { partId, name, qty, unitCost, discount, sellingPrice, value: round2(qty * unitCost - discount) };
  });
}

type Line = Awaited<ReturnType<typeof readLines>>[number];

/** Save the lines and put them into stock; cost price = what one unit really cost after the discount. */
async function stockIn(conn: Conn, purchaseId: number, lines: Line[]) {
  await execute(
    'INSERT INTO purchase_invoice_items (purchase_id, part_id, description, quantity, unit_cost, discount) VALUES ?',
    [lines.map((l) => [purchaseId, l.partId, l.name, l.qty, l.unitCost, l.discount])],
    conn,
  );
  for (const l of lines) {
    await execute('UPDATE inventory_parts SET stock_qty = stock_qty + ?, cost_price = ? WHERE id = ?', [l.qty, round2(l.value / l.qty), l.partId], conn);
    // Unit price on the invoice form (cost + profit margin) becomes the part's selling price.
    if (l.sellingPrice !== null) await execute('UPDATE inventory_parts SET selling_price = ? WHERE id = ?', [l.sellingPrice, l.partId], conn);
  }
}

/** Take a bill's parts back out of stock (before editing or deleting it). Stops if some were already sold. */
async function stockOut(conn: Conn, purchaseId: number) {
  const rows = await query<{ partId: number | null; qty: number; name: string; stock: number | null }>(
    `SELECT pii.part_id AS partId, pii.quantity AS qty, pii.description AS name, ip.stock_qty AS stock
     FROM purchase_invoice_items pii LEFT JOIN inventory_parts ip ON ip.id = pii.part_id
     WHERE pii.purchase_id = ? FOR UPDATE`,
    [purchaseId],
    conn,
  );
  // The same part may be on several lines.
  const need = new Map<number, { qty: number; name: string; stock: number }>();
  for (const r of rows) {
    if (r.partId == null || r.stock == null) continue; // part deleted from Spare Parts
    const cur = need.get(r.partId) ?? { qty: 0, name: r.name, stock: Number(r.stock) };
    cur.qty += Number(r.qty);
    need.set(r.partId, cur);
  }
  return {
    partIds: [...need.keys()],
    /** Lines whose stock was already sold (stock now is less than this bill added). */
    short: [...need.values()].filter((n) => n.stock < n.qty),
    apply: async () => {
      for (const [partId, n] of need) await execute('UPDATE inventory_parts SET stock_qty = stock_qty - ? WHERE id = ?', [n.qty, partId], conn);
      await execute('DELETE FROM purchase_invoice_items WHERE purchase_id = ?', [purchaseId], conn);
    },
  };
}

/** Save a supplier invoice: adds the parts to stock and sets each part's cost price to its net unit cost. */
export async function createPurchaseInvoice(input: PurchaseInput) {
  return runAction(async () => {
    await requirePermission('purchases', 'add');
    const h = readHeader(input);
    // Cash is paid on the spot; credit / cheque bills start unpaid and are paid with "Pay" (Cash Ledger or Supplier Invoices).
    const status: PayStatus = h.paymentType === 'Cash' ? 'Done' : 'Pending';

    return withTransaction(async (conn) => {
      const [sup] = await query<{ name: string }>('SELECT name FROM suppliers WHERE id = ?', [h.supplierId], conn);
      if (!sup) throw new UserError('Supplier not found.');
      const lines = await readLines(conn, input);
      const total = round2(lines.reduce((s, l) => s + l.value, 0));

      const res = await execute(
        `INSERT INTO purchase_invoices (supplier_id, bill_no, bill_date, credit_days, delivery_date, order_no, total, paid_amount, payment_type, due_date,
                                        cheque_no, cheque_bank, status, paid_date, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          h.supplierId,
          h.billNo,
          h.billDate,
          h.creditDays,
          h.deliveryDate,
          h.orderNo,
          total,
          h.paymentType === 'Cash' ? total : 0,
          h.paymentType,
          h.dueDate,
          h.chequeNo,
          h.chequeBank,
          status,
          h.paymentType === 'Cash' ? h.billDate : null,
          h.note,
        ],
        conn,
      );
      // A cash bill is paid in cash on the bill date (shows in the Cash Ledger that day).
      if (h.paymentType === 'Cash' && total > 0) {
        await execute(
          `INSERT INTO purchase_payments (purchase_id, pay_date, amount, method, note) VALUES (?, ?, ?, 'Cash', 'Paid with the bill')`,
          [res.insertId, h.billDate, total],
          conn,
        );
      }
      await stockIn(conn, res.insertId, lines);
      await logActivity(
        conn,
        'Purchases',
        `Supplier invoice${h.billNo ? ` ${h.billNo}` : ''} from ${sup.name}: ${lines.reduce((s, l) => s + l.qty, 0)} parts, ${formatLKR(total)} (${h.paymentType}${h.paymentType === 'Cheque' ? ` #${h.chequeNo}` : ''}${h.creditDays !== null ? ` • ${h.creditDays} days` : ''} • ${status})`,
      );
      return `Supplier invoice saved — ${lines.length} part line${lines.length === 1 ? '' : 's'} added to stock`;
    });
  });
}

const shortMsg = (short: { name: string; qty: number; stock: number }[], what: string) =>
  `Cannot ${what}: some of its parts were already sold — ${short.map((s) => `${s.name} (bill ${s.qty}, in stock ${s.stock})`).join(', ')}.`;

/**
 * Change a supplier invoice: the old lines come out of stock and the new lines go in.
 * Payments already made are kept (a cash bill's own payment follows the new total and date).
 */
export async function updatePurchaseInvoice(purchaseId: number, input: PurchaseInput) {
  return runAction(async () => {
    await requirePermission('purchases', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('purchases.updatePurchaseInvoice', [purchaseId, input]);
    if (held) return held;
    const pid = id(purchaseId, 'Supplier invoice');
    const h = readHeader(input);

    return withTransaction(async (conn) => {
      const [old] = await query<{ type: PurchasePayType; billNo: string | null }>(
        'SELECT payment_type AS type, bill_no AS billNo FROM purchase_invoices WHERE id = ? FOR UPDATE',
        [pid],
        conn,
      );
      if (!old) throw new UserError('Supplier invoice not found.');
      const [sup] = await query<{ name: string }>('SELECT name FROM suppliers WHERE id = ?', [h.supplierId], conn);
      if (!sup) throw new UserError('Supplier not found.');

      // Old lines out of stock, new lines in. Parts already sold from this bill are fine as long as the new quantities still cover them.
      const out = await stockOut(conn, pid);
      await out.apply();
      const lines = await readLines(conn, input);
      const total = round2(lines.reduce((s, l) => s + l.value, 0));
      await stockIn(conn, pid, lines);
      const [below] = await query<{ name: string; stock: number }>(
        'SELECT part_name AS name, stock_qty AS stock FROM inventory_parts WHERE stock_qty < 0 AND id IN (?) LIMIT 1',
        [[...new Set([...out.partIds, ...lines.map((l) => l.partId)])]],
        conn,
      );
      if (below) throw new UserError(`Cannot save: ${below.name} was already sold from this bill — the new quantity would leave ${below.stock} in stock.`);

      // Payments
      const [paid] = await query<{ paid: number }>('SELECT COALESCE(SUM(amount), 0) AS paid FROM purchase_payments WHERE purchase_id = ?', [pid], conn);
      if (h.paymentType === 'Cash') {
        if (old.type !== 'Cash' && Number(paid.paid) > 0)
          throw new UserError('This bill already has payments. Remove them (Pay → history) before changing it to Cash.');
        await execute('DELETE FROM purchase_payments WHERE purchase_id = ?', [pid], conn);
        if (total > 0)
          await execute(
            `INSERT INTO purchase_payments (purchase_id, pay_date, amount, method, note) VALUES (?, ?, ?, 'Cash', 'Paid with the bill')`,
            [pid, h.billDate, total],
            conn,
          );
      } else {
        // Was a cash bill: its automatic payment goes; credit / cheque bills keep the payments made.
        if (old.type === 'Cash') await execute(`DELETE FROM purchase_payments WHERE purchase_id = ? AND note = 'Paid with the bill'`, [pid], conn);
        const [left] = await query<{ paid: number }>('SELECT COALESCE(SUM(amount), 0) AS paid FROM purchase_payments WHERE purchase_id = ?', [pid], conn);
        if (Number(left.paid) > total + 0.001)
          throw new UserError(`The new total (${formatLKR(total)}) is less than what was already paid (${formatLKR(Number(left.paid))}).`);
      }

      await execute(
        `UPDATE purchase_invoices SET supplier_id = ?, bill_no = ?, bill_date = ?, credit_days = ?, delivery_date = ?, order_no = ?, total = ?,
                payment_type = ?, due_date = ?, cheque_no = ?, cheque_bank = ?, note = ?
         WHERE id = ?`,
        [h.supplierId, h.billNo, h.billDate, h.creditDays, h.deliveryDate, h.orderNo, total, h.paymentType, h.dueDate, h.chequeNo, h.chequeBank, h.note, pid],
        conn,
      );
      await refreshPurchase(conn, pid);
      await logActivity(conn, 'Purchases', `Edited supplier invoice${h.billNo ? ` ${h.billNo}` : ''} from ${sup.name}: ${formatLKR(total)} (${h.paymentType})`);
      return 'Supplier invoice updated — stock adjusted';
    });
  });
}

/** Delete a supplier invoice entered by mistake: its parts come out of stock and its payments are removed (Cash / Bank Ledger too). */
export async function deletePurchaseInvoice(purchaseId: number) {
  return runAction(async () => {
    await requirePermission('purchases', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('purchases.deletePurchaseInvoice', [purchaseId]);
    if (held) return held;
    const pid = id(purchaseId, 'Supplier invoice');
    return withTransaction(async (conn) => {
      const [p] = await query<{ billNo: string | null; supplier: string; total: number }>(
        `SELECT pi.bill_no AS billNo, s.name AS supplier, pi.total FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id WHERE pi.id = ? FOR UPDATE`,
        [pid],
        conn,
      );
      if (!p) throw new UserError('Supplier invoice not found.');
      const out = await stockOut(conn, pid);
      if (out.short.length) throw new UserError(shortMsg(out.short, 'delete this bill'));
      await out.apply();
      // Payments made from a bank: their Bank Ledger withdrawals go first.
      await execute(
        'DELETE t FROM bank_transactions t JOIN purchase_payments pp ON pp.id = t.purchase_payment_id WHERE pp.purchase_id = ?',
        [pid],
        conn,
      );
      await execute('DELETE FROM purchase_invoices WHERE id = ?', [pid], conn); // lines and payments go with it
      await logActivity(conn, 'Purchases', `Deleted supplier invoice${p.billNo ? ` ${p.billNo}` : ''} from ${p.supplier} (${formatLKR(Number(p.total))})`);
      return 'Supplier invoice deleted — its parts were taken out of stock';
    });
  });
}

export interface SupplierPaymentInput {
  amount: number | string;
  method: SupplierPayMethod;
  date: string;
  chequeNo?: string;
  /** Bank Transfer / Cheque: the bank it is paid from — recorded as a Bank Ledger withdrawal. */
  bankId?: number | null;
  note?: string;
}

/**
 * Pay a supplier bill (all or part). Cash → taken out of the Cash Ledger on that date. Bank Transfer / Cheque → a Bank
 * Ledger withdrawal from the chosen bank on that date (category "Supplier Payment"), linked to the payment: removing the
 * payment (or the bill) removes it, and deleting it in the Bank Ledger removes the payment.
 */
export async function recordSupplierPayment(purchaseId: number, input: SupplierPaymentInput) {
  return runAction(async () => {
    await requirePermission('purchases', 'edit');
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

      // Bank Transfer / Cheque: paid from a bank (it may go below zero — the Bank Ledger then shows it overdrawn).
      let bank: { id: number; name: string } | null = null;
      if (method !== 'Cash') {
        const [b] = await query<{ id: number; name: string; balance: number }>(
          `SELECT b.id, b.name, b.opening_balance + COALESCE((SELECT SUM(CASE WHEN t.txn_type = 'Withdrawal' THEN -t.amount ELSE t.amount END)
                   FROM bank_transactions t WHERE t.bank_id = b.id), 0) AS balance
           FROM banks b WHERE b.id = ? AND b.is_active = 1`,
          [input.bankId ? id(input.bankId, 'Bank') : 0],
          conn,
        );
        if (!b) throw new UserError(`Pick the bank the ${method === 'Cheque' ? 'cheque' : 'transfer'} is paid from.`);
        bank = { id: b.id, name: b.name };
      }

      const r = await execute(
        'INSERT INTO purchase_payments (purchase_id, pay_date, amount, method, cheque_no, note) VALUES (?, ?, ?, ?, ?, ?)',
        [pid, date, amount, method, chequeNo, note],
        conn,
      );
      if (bank) {
        await execute(`INSERT IGNORE INTO bank_withdrawal_categories (name, kind) VALUES ('Supplier Payment', 'expense')`, [], conn);
        await execute(
          `INSERT INTO bank_transactions (bank_id, txn_date, txn_type, amount, description, category, purchase_payment_id)
           VALUES (?, ?, 'Withdrawal', ?, ?, 'Supplier Payment', ?)`,
          [
            bank.id,
            date,
            amount,
            `${p.supplier}${p.billNo ? ` — invoice ${p.billNo}` : ''} (${method}${chequeNo ? ` #${chequeNo}` : ''})`.slice(0, 200),
            r.insertId,
          ],
          conn,
        );
      }
      await refreshPurchase(conn, pid);
      const left = round2(balance - amount);
      const where = bank ? ` from ${bank.name} (Bank Ledger)` : method === 'Cash' ? ' (Cash Ledger)' : '';
      await logActivity(
        conn,
        'Purchases',
        `Paid ${formatLKR(amount)} (${method}${chequeNo ? ` #${chequeNo}` : ''}) to ${p.supplier}${p.billNo ? ` for invoice ${p.billNo}` : ''}${where}${left > 0 ? ` • balance ${formatLKR(left)}` : ' • fully paid'}`,
      );
      return `${formatLKR(amount)} paid to ${p.supplier}${bank ? ` — withdrawn from ${bank.name} in the Bank Ledger` : ''}${left > 0 ? ` — balance ${formatLKR(left)}` : ' — bill fully paid'}`;
    });
  });
}

/** Undo a supplier payment entered by mistake (its Cash Ledger line or Bank Ledger withdrawal goes too). */
export async function deleteSupplierPayment(paymentId: number) {
  return runAction(async () => {
    await requirePermission('purchases', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('purchases.deleteSupplierPayment', [paymentId]);
    if (held) return held;
    const pid = id(paymentId, 'Payment');
    const r = await withTransaction((conn) => removeSupplierPayment(conn, pid));
    return r.bank ? `Payment removed — taken off ${r.bank} in the Bank Ledger` : 'Payment removed';
  });
}

/** Upcoming Cheques: mark a cheque Pending or Done (cleared). kind = 'bill' for a cheque bill, 'payment' for a cheque paid on a credit bill. */
export async function setChequeStatus(kind: 'bill' | 'payment', chequeId: number, status: ChequeStatus) {
  return runAction(async () => {
    await requirePermission('purchases', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('purchases.setChequeStatus', [kind, chequeId, status]);
    if (held) return held;
    const cid = id(chequeId, 'Cheque');
    const st = oneOf(status, ['Pending', 'Done'] as const, 'status');
    return withTransaction(async (conn) => {
      const [c] =
        kind === 'bill'
          ? await query<{ chequeNo: string | null; supplier: string }>(
              `SELECT pi.cheque_no AS chequeNo, s.name AS supplier FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id
               WHERE pi.id = ? AND pi.payment_type = 'Cheque'`,
              [cid],
              conn,
            )
          : await query<{ chequeNo: string | null; supplier: string }>(
              `SELECT pp.cheque_no AS chequeNo, s.name AS supplier FROM purchase_payments pp
               JOIN purchase_invoices pi ON pi.id = pp.purchase_id JOIN suppliers s ON s.id = pi.supplier_id
               WHERE pp.id = ? AND pp.method = 'Cheque'`,
              [cid],
              conn,
            );
      if (!c) throw new UserError('Cheque not found.');
      await execute(`UPDATE ${kind === 'bill' ? 'purchase_invoices' : 'purchase_payments'} SET cheque_status = ? WHERE id = ?`, [st, cid], conn);
      await logActivity(conn, 'Purchases', `Cheque${c.chequeNo ? ` #${c.chequeNo}` : ''} to ${c.supplier} marked ${st}`);
      return `Cheque${c.chequeNo ? ` #${c.chequeNo}` : ''} marked ${st}`;
    });
  });
}
