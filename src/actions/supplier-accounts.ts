'use server';

import { getSessionUser } from '@/lib/session';
import { query } from '@/lib/db';
import { UserError, id } from '@/lib/action-utils';
import { hasPerm } from '@/lib/permissions';
import type { SupplierAccount, SupplierOpenBill } from '@/lib/supplier-accounts';

/** Bank Ledger, Cash Ledger or Purchases users may look at a supplier's payments. */
async function allowed() {
  const user = await getSessionUser();
  if (!user) throw new UserError('Your session has ended — please sign in again.');
  if (!['bank', 'cashbook', 'purchases'].some((m) => hasPerm(user.permissions, m as 'bank', 'view')))
    throw new UserError('You need the Bank Ledger, Cash Ledger or Purchases privilege to see supplier payments.');
}

/** Credit / cheque bills with money still owed (Bank / Cash Ledger → Supplier Payment form), oldest first. */
export async function listOpenSupplierBills(): Promise<SupplierOpenBill[]> {
  await allowed();
  const rows = await query<SupplierOpenBill>(
    `SELECT pi.id, pi.supplier_id AS supplierId, s.name AS supplierName, pi.bill_no AS billNo, pi.bill_date AS billDate, pi.due_date AS dueDate,
            pi.payment_type AS paymentType, pi.total, pi.total - pi.paid_amount AS balance
     FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id
     WHERE pi.payment_type <> 'Cash' AND pi.total - pi.paid_amount > 0.005
     ORDER BY s.name, pi.bill_date, pi.id`,
  );
  return rows.map((r) => ({ ...r, total: Number(r.total), balance: Math.round(Number(r.balance) * 100) / 100 }));
}

/** One supplier's account: bills, every payment (with the bank / cash it came from) and the balance owed. */
export async function getSupplierAccount(supplierId: number): Promise<SupplierAccount> {
  await allowed();
  const sid = id(supplierId, 'Supplier');
  const [s] = await query<{ id: number; name: string; phone: string | null }>('SELECT id, name, phone FROM suppliers WHERE id = ?', [sid]);
  if (!s) throw new UserError('Supplier not found.');
  const [bills, payments] = await Promise.all([
    query<SupplierAccount['bills'][number]>(
      `SELECT pi.id, pi.bill_no AS billNo, pi.bill_date AS billDate, pi.due_date AS dueDate, pi.payment_type AS paymentType, pi.total,
              pi.paid_amount AS paid, pi.status
       FROM purchase_invoices pi WHERE pi.supplier_id = ? ORDER BY pi.bill_date, pi.id`,
      [sid],
    ),
    query<SupplierAccount['payments'][number]>(
      `SELECT pp.id, pp.purchase_id AS purchaseId, pi.bill_no AS billNo, pp.pay_date AS date, pp.amount, pp.method, pp.cheque_no AS chequeNo,
              pp.cheque_status AS chequeStatus, pp.note, b.name AS bankName, t.id AS bankTxnId
       FROM purchase_payments pp JOIN purchase_invoices pi ON pi.id = pp.purchase_id
       LEFT JOIN bank_transactions t ON t.purchase_payment_id = pp.id LEFT JOIN banks b ON b.id = t.bank_id
       WHERE pi.supplier_id = ? ORDER BY pp.pay_date, pp.id`,
      [sid],
    ),
  ]);
  const n = (v: unknown) => Number(v) || 0;
  const billed = bills.reduce((t, b) => t + n(b.total), 0);
  const paid = payments.reduce((t, p) => t + n(p.amount), 0);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    supplier: s,
    bills: bills.map((b) => ({ ...b, total: n(b.total), paid: n(b.paid) })),
    payments: payments.map((p) => ({ ...p, amount: n(p.amount) })),
    billed: r2(billed),
    paid: r2(paid),
    balance: r2(billed - paid),
    paidByBank: r2(payments.filter((p) => p.bankTxnId).reduce((t, p) => t + n(p.amount), 0)),
    paidInCash: r2(payments.filter((p) => p.method === 'Cash').reduce((t, p) => t + n(p.amount), 0)),
  };
}
