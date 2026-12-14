// Invoice payments and their Bank Ledger entries. Server-side only.
import { execute, logActivity, query } from '@/lib/db';
import { UserError, id } from '@/lib/action-utils';
import { formatLKR } from '@/lib/format';
import { settleInvoice } from '@/lib/invoice-sync';
import { insertItems } from '@/lib/line-items';
import { BANKED_METHODS, type PaymentLine } from '@/lib/types';

type Conn = Parameters<typeof insertItems>[0];
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Bank checks for payment lines: a bank given on a Card / Bank Transfer line must be an active bank, and a Bank Transfer
 * must name its bank once any bank is set up (so the Bank Ledger stays complete). Cash never has a bank.
 */
export async function checkPaymentBanks(conn: Conn, lines: PaymentLine[]): Promise<PaymentLine[]> {
  const banks = await query<{ id: number }>('SELECT id FROM banks WHERE is_active = 1', [], conn);
  const active = new Set(banks.map((b) => b.id));
  return lines.map((l) => {
    const bankId = BANKED_METHODS.includes(l.method) && l.bankId ? id(l.bankId, 'Bank') : null;
    if (bankId && !active.has(bankId)) throw new UserError('The bank picked for the payment was not found — pick another bank.');
    if (l.method === 'Bank Transfer' && !bankId && active.size) throw new UserError(`Pick the bank the ${formatLKR(l.amount)} bank transfer was paid into.`);
    return { method: l.method, amount: l.amount, bankId };
  });
}

/**
 * Saves payment lines on an invoice. A line paid into a bank also writes one Bank Ledger deposit (credit) linked to the
 * payment — the unique link means a payment can never be in the ledger twice. Does not change the invoice's paid amount.
 */
export async function addInvoicePayments(conn: Conn, invoiceId: number, date: string, lines: PaymentLine[], note: string) {
  if (!lines.length) return;
  const [inv] = await query<{ num: string; customer: string }>(
    `SELECT i.invoice_number AS num, COALESCE(c.full_name, NULLIF(i.guest_name, ''), 'walk-in customer') AS customer
     FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.id = ?`,
    [invoiceId],
    conn,
  );
  for (const l of lines) {
    const res = await execute(
      'INSERT INTO invoice_payments (invoice_id, payment_date, amount, payment_method, bank_id, note) VALUES (?, ?, ?, ?, ?, ?)',
      [invoiceId, date, l.amount, l.method, l.bankId ?? null, note],
      conn,
    );
    if (l.bankId) {
      await execute(
        `INSERT INTO bank_transactions (bank_id, txn_date, txn_type, amount, description, invoice_payment_id) VALUES (?, ?, 'Deposit', ?, ?, ?)`,
        [l.bankId, date, l.amount, `${inv.num} — ${inv.customer} (${l.method})`.slice(0, 200), res.insertId],
        conn,
      );
    }
  }
}

/**
 * Reverses one invoice payment: removes it and its Bank Ledger entry, takes it off the invoice's paid amount and puts that
 * amount back on credit (status, method and due date recalculated). Cash payments leave the Cash Ledger the same way.
 */
export async function reverseInvoicePayment(conn: Conn, paymentId: number) {
  const [p] = await query<{ id: number; invoiceId: number; amount: number; method: string; bank: string | null }>(
    `SELECT ip.id, ip.invoice_id AS invoiceId, ip.amount, ip.payment_method AS method, b.name AS bank
     FROM invoice_payments ip LEFT JOIN banks b ON b.id = ip.bank_id WHERE ip.id = ?`,
    [id(paymentId, 'Payment')],
    conn,
  );
  if (!p) throw new UserError('Payment not found — it may already have been reversed.');
  const [inv] = await query<{ num: string; paid: number }>(
    'SELECT invoice_number AS num, paid_amount AS paid FROM invoices WHERE id = ? FOR UPDATE',
    [p.invoiceId],
    conn,
  );
  const amount = Number(p.amount);
  await execute('DELETE FROM bank_transactions WHERE invoice_payment_id = ?', [p.id], conn);
  await execute('DELETE FROM invoice_payments WHERE id = ?', [p.id], conn);
  await execute('UPDATE invoices SET paid_amount = ? WHERE id = ?', [Math.max(0, round2(Number(inv.paid) - amount)), p.invoiceId], conn);
  const status = await settleInvoice(conn, p.invoiceId);
  const what = `${p.method}${p.bank ? ` (${p.bank})` : ''} ${formatLKR(amount)}`;
  await logActivity(conn, 'Billing & Credit', `Reversed payment ${what} on ${inv.num} — now ${status}${p.bank ? '; Bank Ledger entry removed' : ''}`);
  return { invoiceNumber: inv.num, amount, status, bank: p.bank };
}
