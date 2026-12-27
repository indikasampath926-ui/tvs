'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, nextDocNumber, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import { insertItems, sanitizeItems } from '@/lib/line-items';
import { settleInvoice, syncJobInvoice } from '@/lib/invoice-sync';
import { reminderNote, saveInvoiceReminder } from '@/lib/reminders';
import { getInvoices } from '@/lib/data';
import { addInvoicePayments, checkPaymentBanks, reverseInvoicePayment } from '@/lib/invoice-payments';
import { BANKED_METHODS, SETTLEMENT_METHODS, type Invoice, type LineItem, type PaymentLine, type PaymentMethod } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';
import { applyInvoiceWarrantyParts, cleanWarrantyIds } from '@/lib/warranty-invoice';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Validates payment lines; merges lines with the same method (and bank); total may not exceed `max`. Banks are checked by checkPaymentBanks. */
function cleanPayments(raw: unknown, max: number, { required = false } = {}): PaymentLine[] {
  if (!Array.isArray(raw)) throw new UserError('Invalid payment details.');
  if (raw.length > 10) throw new UserError('Too many payment lines.');
  const merged = new Map<string, PaymentLine>();
  for (const r of raw) {
    const amount = num(r?.amount || 0, 'Payment amount', { min: 0 });
    if (amount === 0) continue;
    const method = oneOf(r?.method, SETTLEMENT_METHODS, 'payment method');
    const bankId = BANKED_METHODS.includes(method) && Number(r?.bankId) > 0 ? Number(r.bankId) : null;
    const key = `${method}|${bankId ?? ''}`;
    const prev = merged.get(key);
    merged.set(key, { method, amount: round2((prev?.amount ?? 0) + amount), bankId });
  }
  const lines = [...merged.values()];
  const total = round2(lines.reduce((s, l) => s + l.amount, 0));
  if (required && total <= 0) throw new UserError('Enter at least one payment amount.');
  if (total > round2(max)) throw new UserError(`Payments (${formatLKR(total)}) exceed the amount due (${formatLKR(max)}).`);
  return lines;
}

const describe = (lines: PaymentLine[]) => lines.map((l) => `${l.method}${l.bankId ? ' (to bank)' : ''} ${formatLKR(l.amount)}`).join(' + ');

/**
 * Shared by job card invoices and Parts Sales: snapshot warranties, work out totals & payment status,
 * save the invoice, its lines and payments, and deduct the billed parts from stock.
 */
async function issueBill(
  conn: Parameters<typeof insertItems>[0],
  bill: {
    jobCardId: number | null;
    customerId: number | null;
    bikeId: number | null;
    guestName?: string | null;
    guestPhone?: string | null;
    isPartsSale?: boolean;
    nextServiceKm?: number | null;
    cashierName?: string | null;
    items: LineItem[];
    discount: number;
    payments: unknown;
    dueDate?: string;
  },
) {
  let items = bill.items;
  // Snapshot each part's current warranty onto the invoice line.
  const partIds = items.filter((i) => i.type === 'part' && i.partId).map((i) => i.partId);
  if (partIds.length) {
    const w = await query<{ id: number; warranty: string | null }>('SELECT id, warranty FROM inventory_parts WHERE id IN (?)', [partIds], conn);
    const byId = new Map(w.map((r) => [r.id, r.warranty]));
    items = items.map((i) => (i.type === 'part' && i.partId ? { ...i, warranty: byId.get(i.partId) ?? null } : i));
  }

  const subtotal = calcItemsSubtotal(items);
  if (bill.discount > subtotal) throw new UserError('Discount cannot exceed the subtotal.');
  const total = round2(subtotal - bill.discount);
  const payments = await checkPaymentBanks(conn, cleanPayments(bill.payments ?? [], total));
  const paid = round2(payments.reduce((s, p) => s + p.amount, 0));
  const balance = round2(total - paid);
  if (balance > 0 && !bill.customerId) throw new UserError('Credit needs a registered customer — pick one, or take the full amount now.');
  const method: PaymentMethod = balance > 0 ? 'Credit' : payments.length === 1 ? payments[0].method : 'Split';
  const status = balance <= 0 ? 'Paid' : paid > 0 ? 'Partial Credit' : 'Unpaid Credit';
  const dueDate = balance > 0 ? dateStr(bill.dueDate || isoDate(14), 'Credit due date') : isoDate();

  const invoiceNumber = await nextDocNumber(conn, 'invoices', 'invoice_number', `INV-${isoDate().slice(0, 4)}-`);
  const res = await execute(
    `INSERT INTO invoices (invoice_number, job_card_id, customer_id, bike_id, guest_name, guest_phone, is_parts_sale, next_service_km, cashier_name,
                           invoice_date, due_date, subtotal, discount, total_amount, paid_amount, payment_method, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      invoiceNumber,
      bill.jobCardId,
      bill.customerId,
      bill.bikeId,
      bill.guestName || null,
      bill.guestPhone || null,
      bill.isPartsSale ? 1 : 0,
      bill.nextServiceKm ?? null,
      bill.cashierName || null,
      isoDate(),
      dueDate,
      subtotal,
      bill.discount,
      total,
      paid,
      method,
      status,
    ],
    conn,
  );
  await insertItems(conn, 'invoice_items', 'invoice_id', res.insertId, items);

  // Payments into a bank are also written to the Bank Ledger (one entry per payment).
  await addInvoicePayments(conn, res.insertId, isoDate(), payments, balance > 0 ? 'Advance on credit bill' : 'Payment at invoicing');

  // Deduct stock for every billed part, then warn about anything that dropped to its reorder level.
  const partItems = items.filter((i) => i.type === 'part' && i.partId);
  await assertInStock(conn, partItems);
  for (const item of partItems) {
    await execute('UPDATE inventory_parts SET stock_qty = GREATEST(stock_qty - ?, 0) WHERE id = ?', [item.qty, item.partId], conn);
  }
  if (partItems.length) {
    const low = await query<{ name: string; stock: number }>(
      'SELECT part_name AS name, stock_qty AS stock FROM inventory_parts WHERE id IN (?) AND stock_qty <= min_stock_alert',
      [partItems.map((i) => i.partId)],
      conn,
    );
    for (const p of low) {
      await logActivity(conn, 'Inventory', `Low stock warning triggered for ${p.name} (${p.stock} left)`, 'System');
    }
  }
  return { invoiceId: res.insertId, invoiceNumber, total, status, payments, balance };
}

export interface PartsSaleInput {
  /** A registered customer (needed for credit) — or leave 0 and type a walk-in name/phone. */
  customerId?: number;
  name?: string;
  phone?: string;
  items: LineItem[];
  discount: number | string;
  payments: PaymentLine[];
  /** Who took the money (printed on the receipt). */
  cashierName?: string;
}

/** Counter sale of spare parts — no job card or bike. Stock is deducted; unpaid balance goes on the customer's credit. */
export async function createPartsSale(input: PartsSaleInput) {
  return runAction(async () => {
    await requirePermission('parts_sales', 'add');
    const discount = num(input.discount || 0, 'Discount', { min: 0 });
    const customerId = input.customerId ? id(input.customerId, 'Customer') : null;
    const guestName = text(input.name, 'Customer name', { max: 120 });
    const guestPhone = text(input.phone, 'Phone', { max: 20 });
    const cashierName = text(input.cashierName, 'Cashier name', { max: 80 });

    return withTransaction(async (conn) => {
      let who = guestName || 'walk-in customer';
      if (customerId) {
        const [c] = await query<{ name: string }>('SELECT full_name AS name FROM customers WHERE id = ?', [customerId], conn);
        if (!c) throw new UserError('Customer not found.');
        who = c.name;
      }
      const sold = await sanitizeItems(input.items, conn, { allowPriceOverride: true });
      if (sold.some((i) => i.type !== 'part')) throw new UserError('A parts sale can only contain spare parts.');
      // Parts incentive: every part on a counter sale counts for the cashier (staff member matched by name, as in payroll).
      const cashierStaff = cashierName ? await staffForCashier(conn, cashierName) : null;
      const items = cashierStaff ? sold.map((i) => ({ ...i, staffId: cashierStaff })) : sold;

      const { invoiceNumber, total, status, payments, balance } = await issueBill(conn, {
        jobCardId: null,
        customerId,
        bikeId: null,
        guestName: customerId ? null : guestName,
        guestPhone: customerId ? null : guestPhone,
        cashierName,
        isPartsSale: true,
        items,
        discount,
        payments: input.payments,
      });
      await logActivity(
        conn,
        'Parts Sales',
        `Sold parts on ${invoiceNumber} to ${who}${cashierName ? ` (cashier: ${cashierName})` : ''} (${items.reduce((s, i) => s + i.qty, 0)} items, ${formatLKR(total)} • ${status}${payments.length ? ` • Paid ${describe(payments)}` : ''}${balance > 0 ? ` • Balance ${formatLKR(balance)}` : ''})`,
      );
      return `Parts sale ${invoiceNumber} saved`;
    });
  });
}

export interface InvoiceInput {
  jobCardId?: number | null;
  customerId: number;
  bikeId: number;
  items?: LineItem[]; // for a job card: if given, replaces the job's items before billing
  discount: number | string;
  /** Money received now, possibly split across methods. Empty = full credit. */
  payments: PaymentLine[];
  dueDate?: string;
  /** Optional next-service date (YYYY-MM-DD) — creates a service reminder for the bike. */
  reminderDate?: string;
  /** Service types planned for the next service (e.g. "Full Service, Oil Change") — saved as the reminder note. */
  reminderServices?: string;
  /** Optional odometer reading (km) for the next service — printed on the bill. */
  nextServiceKm?: number | string;
  /** Replacement Stock parts (warranty_stock ids) fitted on this bill free of charge — they leave Replacement Stock. */
  warrantyItemIds?: number[];
}

export async function createInvoice(input: InvoiceInput) {
  return runAction(async () => {
    await requirePermission('billing', 'add');
    const discount = num(input.discount || 0, 'Discount', { min: 0 });
    let customerId = id(input.customerId, 'Customer');
    let bikeId = id(input.bikeId, 'Motorcycle');
    const reminderDate = input.reminderDate ? dateStr(input.reminderDate, 'Service reminder date') : null;
    const nextServiceKm = input.nextServiceKm ? num(input.nextServiceKm, 'Next service km', { min: 1, int: true }) : null;
    const reminderServices = text(input.reminderServices, 'Next service types', { max: 200 });
    const warrantyIds = cleanWarrantyIds(input.warrantyItemIds);

    return withTransaction(async (conn) => {
      let items: LineItem[];
      let jobNumber: string | null = null;
      const jobCardId = input.jobCardId ? id(input.jobCardId, 'Job card') : null;

      if (jobCardId) {
        const [job] = await query<{ num: string; customerId: number; bikeId: number; invoiced: number | null }>(
          `SELECT j.job_number AS num, j.customer_id AS customerId, j.bike_id AS bikeId, i.id AS invoiced
           FROM job_cards j LEFT JOIN invoices i ON i.job_card_id = j.id WHERE j.id = ? FOR UPDATE`,
          [jobCardId],
          conn,
        );
        if (!job) throw new UserError('Job card not found.');
        if (job.invoiced) throw new UserError(`${job.num} has already been invoiced.`);
        jobNumber = job.num;
        customerId = job.customerId;
        bikeId = job.bikeId;
        if (input.items !== undefined) {
          // Items edited on the invoice form: save them to the job card too, so both stay identical.
          items = await sanitizeItems(input.items, conn, { allowPriceOverride: true, allowEmpty: warrantyIds.length > 0 });
          const current = await query<LineItem>(
            `SELECT item_type AS type, part_id AS partId, staff_id AS staffId, description AS name, quantity AS qty, unit_price AS unitPrice, discount
             FROM job_card_items WHERE job_card_id = ? ORDER BY id`,
            [jobCardId],
            conn,
          );
          const key = (list: LineItem[]) =>
            JSON.stringify(list.map((i) => [i.type, i.partId, i.staffId ?? null, i.name, i.qty, Number(i.unitPrice), Number(i.discount) || 0]));
          if (key(current) !== key(items)) {
            await execute('DELETE FROM job_card_items WHERE job_card_id = ?', [jobCardId], conn);
            await insertItems(conn, 'job_card_items', 'job_card_id', jobCardId, items);
            await logActivity(
              conn,
              'Job Cards',
              `Updated parts & labor on ${job.num} while invoicing (${items.length} items, ${formatLKR(calcItemsSubtotal(items))})`,
            );
          }
        } else {
          items = await query<LineItem>(
            `SELECT item_type AS type, part_id AS partId, staff_id AS staffId, description AS name, quantity AS qty, unit_price AS unitPrice, discount
             FROM job_card_items WHERE job_card_id = ? ORDER BY id`,
            [jobCardId],
            conn,
          );
        }
        if (items.length === 0 && !warrantyIds.length) throw new UserError(`${job.num} has no parts or labor to bill.`);
      } else {
        const [ok] = await query<{ n: number }>('SELECT 1 AS n FROM bikes WHERE id = ? AND customer_id = ?', [bikeId, customerId], conn);
        if (!ok) throw new UserError('Selected motorcycle does not belong to this customer.');
        items = await sanitizeItems(input.items, conn, { allowPriceOverride: true, allowEmpty: warrantyIds.length > 0 });
      }

      const { invoiceId, invoiceNumber, total, status, payments, balance } = await issueBill(conn, {
        jobCardId,
        customerId,
        bikeId,
        items,
        discount,
        payments: input.payments,
        dueDate: input.dueDate,
        nextServiceKm,
      });
      // Warranty replacement lines: fitted free of charge, taken out of Replacement Stock.
      const fitted = await applyInvoiceWarrantyParts(conn, { id: invoiceId, number: invoiceNumber, bikeId, jobCardId }, warrantyIds);

      if (jobCardId) {
        await execute(`UPDATE job_cards SET status = 'Completed' WHERE id = ?`, [jobCardId], conn);
      }

      // Next service reminder for this bike (shown under the 🔔 on that date).
      if (reminderDate) await saveInvoiceReminder(conn, invoiceId, bikeId, reminderDate, reminderNote(reminderServices, invoiceNumber, nextServiceKm));

      const [cust] = await query<{ name: string }>('SELECT full_name AS name FROM customers WHERE id = ?', [customerId], conn);
      await logActivity(
        conn,
        'Billing & Credit',
        `Issued ${invoiceNumber}${jobNumber ? ` for ${jobNumber}` : ''} to ${cust?.name ?? 'customer'} (${formatLKR(total)} • ${status}${payments.length ? ` • Paid ${describe(payments)}` : ''}${balance > 0 ? ` • Balance ${formatLKR(balance)}` : ''}${fitted ? ` • ${fitted} warranty part(s) included` : ''})`,
      );
      return `Invoice ${invoiceNumber} issued${fitted ? ` — ${fitted} warranty part(s) taken from Replacement Stock` : ''}`;
    });
  });
}

export async function recordCreditPayment(invoiceId: number, input: { payments: PaymentLine[]; note?: string }) {
  return runAction(async () => {
    await requirePermission('billing', 'add');
    const note = text(input.note, 'Note', { max: 255 }) || 'Credit installment';

    return withTransaction(async (conn) => {
      const [inv] = await query<{ id: number; num: string; total: number; paid: number; customer: string }>(
        `SELECT i.id, i.invoice_number AS num, i.total_amount AS total, i.paid_amount AS paid,
                COALESCE(c.full_name, NULLIF(i.guest_name, ''), 'walk-in customer') AS customer
         FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.id = ? FOR UPDATE`,
        [id(invoiceId, 'Invoice')],
        conn,
      );
      if (!inv) throw new UserError('Invoice not found.');
      const balance = round2(inv.total - inv.paid);
      if (balance <= 0) throw new UserError(`${inv.num} is already fully paid.`);
      const payments = await checkPaymentBanks(conn, cleanPayments(input.payments, balance, { required: true }));
      const amount = round2(payments.reduce((s, p) => s + p.amount, 0));

      const newPaid = round2(inv.paid + amount);
      const status = newPaid >= inv.total ? 'Paid' : 'Partial Credit';
      await execute('UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?', [newPaid, status, inv.id], conn);
      await addInvoicePayments(conn, inv.id, isoDate(), payments, note);
      await logActivity(conn, 'Billing & Credit', `Received ${describe(payments)} on ${inv.num} (${inv.customer})`);
      return `Recorded ${formatLKR(amount)} on ${inv.num}`;
    });
  });
}

/**
 * Reverse (cancel) one payment taken on an invoice: it comes off the bill, that amount goes back on credit, and its
 * Bank Ledger entry (bank payments) or Cash Ledger line (cash) disappears with it.
 */
export async function reverseInvoicePaymentAction(paymentId: number) {
  return runAction(async () => {
    await requirePermission('billing', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('billing.reverseInvoicePaymentAction', [paymentId]);
    if (held) return held;
    return withTransaction(async (conn) => {
      const r = await reverseInvoicePayment(conn, paymentId);
      return `Payment of ${formatLKR(r.amount)} reversed on ${r.invoiceNumber}${r.bank ? ` — removed from ${r.bank} in the Bank Ledger` : ''}`;
    });
  });
}

export interface UpdateJobInvoiceInput {
  jobCardId: number;
  items: LineItem[];
  discount: number | string;
  /** Money received now for the extra amount. Empty = goes on credit. */
  payments: PaymentLine[];
  reminderDate?: string;
  /** Service types planned for the next service (e.g. "Full Service, Oil Change") — saved as the reminder note. */
  reminderServices?: string;
  nextServiceKm?: number | string;
  /** The bill's warranty parts after the update (ones left out go back into Replacement Stock). */
  warrantyItemIds?: number[];
}

/**
 * Re-issue the invoice of a job card that was reopened (status moved back from Completed):
 * same invoice number, updated lines / discount / totals / stock, extra payment recorded; job card back to Completed.
 */
export async function updateJobInvoice(input: UpdateJobInvoiceInput) {
  return runAction(async () => {
    await requirePermission('billing', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('billing.updateJobInvoice', [input]);
    if (held) return held;
    const jobCardId = id(input.jobCardId, 'Job card');
    const discount = num(input.discount || 0, 'Discount', { min: 0 });
    const reminderDate = input.reminderDate ? dateStr(input.reminderDate, 'Service reminder date') : null;
    const nextServiceKm = input.nextServiceKm ? num(input.nextServiceKm, 'Next service km', { min: 1, int: true }) : null;
    const reminderServices = text(input.reminderServices, 'Next service types', { max: 200 });
    const warrantyIds = cleanWarrantyIds(input.warrantyItemIds);

    return withTransaction(async (conn) => {
      const [job] = await query<{ num: string; bikeId: number; status: string; invoiced: number | null }>(
        `SELECT j.job_number AS num, j.bike_id AS bikeId, j.status, i.id AS invoiced
         FROM job_cards j LEFT JOIN invoices i ON i.job_card_id = j.id WHERE j.id = ? FOR UPDATE`,
        [jobCardId],
        conn,
      );
      if (!job) throw new UserError('Job card not found.');
      if (!job.invoiced) throw new UserError(`${job.num} has no invoice yet — use Generate Invoice.`);
      if (job.status === 'Completed') throw new UserError(`${job.num} is Completed — change its status (e.g. to In Progress) to update the invoice.`);

      const items = await sanitizeItems(input.items, conn, { allowPriceOverride: true, allowEmpty: warrantyIds.length > 0 });
      if (items.length === 0 && !warrantyIds.length) throw new UserError(`${job.num} has no parts or labor to bill.`);
      await execute('DELETE FROM job_card_items WHERE job_card_id = ?', [jobCardId], conn);
      await insertItems(conn, 'job_card_items', 'job_card_id', jobCardId, items);

      const inv = (await syncJobInvoice(conn, jobCardId, { discount }))!;
      await applyInvoiceWarrantyParts(conn, { id: inv.id, number: inv.num, bikeId: job.bikeId, jobCardId }, warrantyIds);
      const [cur] = await query<{ total: number; paid: number }>(
        'SELECT total_amount AS total, paid_amount AS paid FROM invoices WHERE id = ?',
        [inv.id],
        conn,
      );
      // Only the new money received now is added; payments already on the bill (and their Bank Ledger entries) are kept as they are.
      const payments = await checkPaymentBanks(conn, cleanPayments(input.payments ?? [], round2(Number(cur.total) - Number(cur.paid))));
      const amount = round2(payments.reduce((s, p) => s + p.amount, 0));
      if (payments.length) {
        await addInvoicePayments(conn, inv.id, isoDate(), payments, 'Payment on updated bill');
        await execute('UPDATE invoices SET paid_amount = paid_amount + ? WHERE id = ?', [amount, inv.id], conn);
      }
      await execute('UPDATE invoices SET next_service_km = ? WHERE id = ?', [nextServiceKm, inv.id], conn);
      const status = await settleInvoice(conn, inv.id);
      await execute(`UPDATE job_cards SET status = 'Completed' WHERE id = ?`, [jobCardId], conn);
      // Re-issuing replaces the reminder this invoice set earlier (no duplicates).
      if (reminderDate) await saveInvoiceReminder(conn, inv.id, job.bikeId, reminderDate, reminderNote(reminderServices, inv.num, nextServiceKm));
      await logActivity(
        conn,
        'Billing & Credit',
        `Re-issued ${inv.num} for ${job.num} (${formatLKR(Number(cur.total))} • ${status}${payments.length ? ` • Paid ${describe(payments)}` : ''})`,
      );
      return `Invoice ${inv.num} updated`;
    });
  });
}

/** Staff member for a cashier's name: exact name first, else "Preethi" matching cashier "Preethi Abeyrathne" (same rule as payroll). */
async function staffForCashier(conn: Parameters<typeof query>[2], cashierName: string): Promise<number | null> {
  const [s] = await query<{ id: number }>(
    `SELECT id FROM staff WHERE is_active = 1 AND (full_name = ? OR ? LIKE CONCAT(full_name, ' %'))
     ORDER BY full_name = ? DESC, CHAR_LENGTH(full_name) DESC LIMIT 1`,
    [cashierName, cashierName, cashierName],
    conn,
  );
  return s?.id ?? null;
}

/** A customer's bills with credit still to pay, oldest first (opened from the credit warning on a new job card). */
export async function getUnpaidInvoices(customerId: number): Promise<Invoice[]> {
  await requirePermission('jobs', 'view');
  const list = await getInvoices({ customerId: id(customerId, 'Customer') });
  return list.filter((i) => i.totalAmount - i.paidAmount > 0.005).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}

/** Out-of-stock parts can't be billed: each part's total quantity must be in stock. */
async function assertInStock(conn: Parameters<typeof query>[2], items: LineItem[]) {
  const need = new Map<number, number>();
  for (const i of items) if (i.type === 'part' && i.partId) need.set(i.partId, (need.get(i.partId) ?? 0) + Number(i.qty));
  if (!need.size) return;
  const rows = await query<{ id: number; name: string; stock: number }>(
    'SELECT id, part_name AS name, stock_qty AS stock FROM inventory_parts WHERE id IN (?) FOR UPDATE',
    [[...need.keys()]],
    conn,
  );
  for (const r of rows) {
    const q = need.get(r.id) ?? 0;
    if (q > Number(r.stock))
      throw new UserError(
        Number(r.stock) <= 0 ? `${r.name} is out of stock — it can't be billed.` : `Only ${r.stock} of ${r.name} in stock (the bill has ${q}).`,
      );
  }
}

// ---------------------------------------------------------------- Parts Sales → Manage Bill

export interface UpdatePartsSaleInput {
  items: LineItem[];
  discount: number | string;
  cashierName?: string;
  /** Walk-in bills only (a registered customer's bill keeps the customer). */
  name?: string;
  phone?: string;
  /** Money taken now towards the balance after the change. Empty = it stays on credit. */
  payments?: PaymentLine[];
}

/** A parts sale bill, locked for a change. */
async function lockPartsSale(conn: Parameters<typeof query>[2], invoiceId: number) {
  const [inv] = await query<{ id: number; num: string; customerId: number | null; paid: number; total: number; customer: string }>(
    `SELECT i.id, i.invoice_number AS num, i.customer_id AS customerId, i.paid_amount AS paid, i.total_amount AS total,
            COALESCE(c.full_name, NULLIF(i.guest_name, ''), 'walk-in customer') AS customer
     FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.id = ? AND i.is_parts_sale = 1 FOR UPDATE`,
    [id(invoiceId, 'Bill')],
    conn,
  );
  if (!inv) throw new UserError('Parts sale bill not found — it may have been cancelled.');
  return inv;
}

/** Quantity of each part on a bill's lines. */
const partQty = (items: { partId: number | null; qty: number; type?: string }[]) => {
  const m = new Map<number, number>();
  for (const i of items) if ((i.type ?? 'part') === 'part' && i.partId) m.set(i.partId, (m.get(i.partId) ?? 0) + Number(i.qty));
  return m;
};

/**
 * Edit a parts sale bill (same bill number): its parts, quantities, prices and discounts, the bill discount, the cashier and
 * a walk-in's name / phone. Stock moves by the difference only; payments already taken stay as they are, and any new money
 * for the balance can be taken in the same step. The bill total may not drop below what has been paid — reverse a payment first.
 */
export async function updatePartsSale(invoiceId: number, input: UpdatePartsSaleInput) {
  return runAction(async () => {
    await requirePermission('parts_sales', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('billing.updatePartsSale', [invoiceId, input]);
    if (held) return held;
    const discount = num(input.discount || 0, 'Discount', { min: 0 });
    const cashierName = text(input.cashierName, 'Cashier name', { max: 80 });
    const guestName = text(input.name, 'Customer name', { max: 120 });
    const guestPhone = text(input.phone, 'Phone', { max: 20 });

    return withTransaction(async (conn) => {
      const inv = await lockPartsSale(conn, invoiceId);
      const sold = await sanitizeItems(input.items, conn, { allowPriceOverride: true });
      if (sold.some((i) => i.type !== 'part')) throw new UserError('A parts sale can only contain spare parts.');
      const cashierStaff = cashierName ? await staffForCashier(conn, cashierName) : null;
      const old = await query<{ partId: number | null; qty: number; warranty: string | null }>(
        'SELECT part_id AS partId, quantity AS qty, warranty FROM invoice_items WHERE invoice_id = ?',
        [inv.id],
        conn,
      );
      // Lines already on the bill keep the warranty printed on it; new parts take the part's current one.
      const oldWarranty = new Map(old.filter((o) => o.partId).map((o) => [o.partId!, o.warranty]));
      const newIds = sold.filter((i) => i.partId && !oldWarranty.has(i.partId)).map((i) => i.partId!);
      const cur = newIds.length
        ? new Map((await query<{ id: number; w: string | null }>('SELECT id, warranty AS w FROM inventory_parts WHERE id IN (?)', [newIds], conn)).map((r) => [r.id, r.w]))
        : new Map<number, string | null>();
      const items = sold.map((i) => ({
        ...i,
        staffId: cashierStaff ?? i.staffId ?? null,
        warranty: i.partId ? (oldWarranty.has(i.partId) ? oldWarranty.get(i.partId)! : (cur.get(i.partId) ?? null)) : null,
      }));

      const subtotal = calcItemsSubtotal(items);
      if (discount > subtotal) throw new UserError('Discount cannot exceed the subtotal.');
      const total = round2(subtotal - discount);
      const paid = round2(Number(inv.paid));
      if (total < paid)
        throw new UserError(`The new total (${formatLKR(total)}) is less than what was already paid (${formatLKR(paid)}) — reverse a payment first, then edit the bill.`);
      const payments = await checkPaymentBanks(conn, cleanPayments(input.payments ?? [], round2(total - paid)));
      const taken = round2(payments.reduce((s, p) => s + p.amount, 0));
      if (round2(total - paid - taken) > 0 && !inv.customerId)
        throw new UserError(`A walk-in bill can't be left on credit — take the remaining ${formatLKR(round2(total - paid - taken))} now.`);

      // Stock: put back what the bill had, take what it has now (only the difference moves).
      const before = partQty(old);
      const after = partQty(items);
      const ids = [...new Set([...before.keys(), ...after.keys()])];
      if (ids.length) {
        const stock = await query<{ id: number; name: string; stock: number }>(
          'SELECT id, part_name AS name, stock_qty AS stock FROM inventory_parts WHERE id IN (?) FOR UPDATE',
          [ids],
          conn,
        );
        for (const s of stock) {
          const more = (after.get(s.id) ?? 0) - (before.get(s.id) ?? 0);
          if (more > Number(s.stock))
            throw new UserError(Number(s.stock) <= 0 ? `${s.name} is out of stock — it can't be added.` : `Only ${s.stock} more of ${s.name} in stock (the change needs ${more}).`);
        }
        for (const pid of ids) {
          const more = (after.get(pid) ?? 0) - (before.get(pid) ?? 0);
          if (more) await execute('UPDATE inventory_parts SET stock_qty = GREATEST(stock_qty - ?, 0) WHERE id = ?', [more, pid], conn);
        }
      }

      await execute('DELETE FROM invoice_items WHERE invoice_id = ?', [inv.id], conn);
      await insertItems(conn, 'invoice_items', 'invoice_id', inv.id, items);
      await execute(
        `UPDATE invoices SET subtotal = ?, discount = ?, total_amount = ?, cashier_name = ?,
                guest_name = IF(customer_id IS NULL, ?, guest_name), guest_phone = IF(customer_id IS NULL, ?, guest_phone) WHERE id = ?`,
        [subtotal, discount, total, cashierName || null, guestName || null, guestPhone || null, inv.id],
        conn,
      );
      if (payments.length) {
        await addInvoicePayments(conn, inv.id, isoDate(), payments, 'Payment on edited bill');
        await execute('UPDATE invoices SET paid_amount = paid_amount + ? WHERE id = ?', [taken, inv.id], conn);
      }
      const status = await settleInvoice(conn, inv.id);
      await logActivity(
        conn,
        'Parts Sales',
        `Edited ${inv.num} (${inv.customer}): ${formatLKR(Number(inv.total))} → ${formatLKR(total)} • ${status}${payments.length ? ` • Paid ${describe(payments)}` : ''}`,
      );
      return `Bill ${inv.num} updated — ${formatLKR(total)} (${status})`;
    });
  });
}

/**
 * Cancel a parts sale bill: its parts go back into stock, every payment is reversed (cash leaves the Cash Ledger, bank
 * payments their Bank Ledger deposit), and the bill is removed.
 */
export async function deletePartsSale(invoiceId: number) {
  return runAction(async () => {
    await requirePermission('parts_sales', 'delete');
    const held = await holdForApproval('billing.deletePartsSale', [invoiceId]);
    if (held) return held;
    return withTransaction(async (conn) => {
      const inv = await lockPartsSale(conn, invoiceId);
      const pays = await query<{ id: number }>('SELECT id FROM invoice_payments WHERE invoice_id = ?', [inv.id], conn);
      for (const p of pays) await reverseInvoicePayment(conn, p.id);
      const lines = await query<{ partId: number | null; qty: number }>('SELECT part_id AS partId, quantity AS qty FROM invoice_items WHERE invoice_id = ?', [inv.id], conn);
      for (const [pid, qty] of partQty(lines)) await execute('UPDATE inventory_parts SET stock_qty = stock_qty + ? WHERE id = ?', [qty, pid], conn);
      await execute('DELETE FROM invoices WHERE id = ?', [inv.id], conn);
      await logActivity(
        conn,
        'Parts Sales',
        `Cancelled ${inv.num} (${inv.customer}, ${formatLKR(Number(inv.total))}) — parts back in stock${pays.length ? `, ${pays.length} payment(s) reversed` : ''}`,
      );
      return `Bill ${inv.num} cancelled — parts back in stock${pays.length ? ' and payments reversed' : ''}`;
    });
  });
}
