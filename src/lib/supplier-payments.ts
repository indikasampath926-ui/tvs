// Supplier bill payments (Supplier Invoices → Pay). Server-side only.
import { execute, logActivity, query } from '@/lib/db';
import { UserError } from '@/lib/action-utils';
import { formatLKR } from '@/lib/format';

type Conn = Parameters<typeof query>[2];

/** Note on the payment made automatically when a cheque bill's cheque is marked Paid (cleared). */
export const CHEQUE_CLEARED_NOTE = 'Cheque cleared — bill paid by cheque';

/** After payments change: paid amount, status (Pending → In Progress → Done) and paid date from the payments. */
export async function refreshPurchase(conn: Conn, purchaseId: number) {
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

/**
 * Remove a supplier payment together with its Bank Ledger withdrawal (Bank Transfer / Cheque paid from a bank);
 * a cash payment simply leaves the Cash Ledger. The bill's paid amount and status follow. Call inside a transaction.
 */
export async function removeSupplierPayment(conn: Conn, paymentId: number) {
  const [pp] = await query<{ purchaseId: number; amount: number; method: string; supplier: string; type: string; note: string | null; bank: string | null }>(
    `SELECT pp.purchase_id AS purchaseId, pp.amount, pp.method, s.name AS supplier, pi.payment_type AS type, pp.note,
            (SELECT b.name FROM bank_transactions t JOIN banks b ON b.id = t.bank_id WHERE t.purchase_payment_id = pp.id) AS bank
     FROM purchase_payments pp JOIN purchase_invoices pi ON pi.id = pp.purchase_id JOIN suppliers s ON s.id = pi.supplier_id
     WHERE pp.id = ? FOR UPDATE`,
    [paymentId],
    conn,
  );
  if (!pp) throw new UserError('Payment not found.');
  if (pp.type === 'Cash') throw new UserError('This is a cash bill paid on the spot — its payment cannot be removed.');
  await execute('DELETE FROM bank_transactions WHERE purchase_payment_id = ?', [paymentId], conn);
  await execute('DELETE FROM purchase_payments WHERE id = ?', [paymentId], conn);
  await refreshPurchase(conn, pp.purchaseId);
  // The automatic payment of a cleared cheque bill is gone: its cheque is outstanding again.
  if (pp.type === 'Cheque' && pp.method === 'Cheque' && pp.note === CHEQUE_CLEARED_NOTE)
    await execute(`UPDATE purchase_invoices SET cheque_status = 'Pending' WHERE id = ?`, [pp.purchaseId], conn);
  await logActivity(
    conn,
    'Purchases',
    `Removed ${pp.method} payment of ${formatLKR(Number(pp.amount))} to ${pp.supplier}${pp.bank ? ` (taken off ${pp.bank} in the Bank Ledger)` : ''}`,
  );
  return { amount: Number(pp.amount), method: pp.method, supplier: pp.supplier, bank: pp.bank };
}
