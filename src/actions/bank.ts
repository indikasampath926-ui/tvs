'use server';

import { getSessionUser, requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { ALLOWANCES_CATEGORY, SALARY_ADVANCE_CATEGORY, kindFitsType, type BankCategoryKind, type BankTxnType } from '@/lib/types';
import { formatLKR, isoDate } from '@/lib/format';
import { reverseInvoicePayment } from '@/lib/invoice-payments';
import { removeAllowancePayment } from '@/lib/allowances';
import { removeSupplierPayment } from '@/lib/supplier-payments';
import { SUPPLIER_PAYMENT_CATEGORY } from '@/lib/supplier-accounts';
import { removeSalaryAdvance } from '@/lib/salary-advances';
import { hasPerm } from '@/lib/permissions';
import { holdForApproval } from '@/lib/approvals';

export interface BankInput {
  name: string;
  accountNo?: string;
  branch?: string;
  openingBalance?: number | string;
}

function cleanBank(input: BankInput) {
  return {
    name: text(input.name, 'Bank name', { required: true, max: 80 }),
    accountNo: text(input.accountNo, 'Account no', { max: 40 }) || null,
    branch: text(input.branch, 'Branch', { max: 80 }) || null,
    openingBalance: Math.round(num(input.openingBalance || 0, 'Opening balance', { min: 0 }) * 100) / 100,
  };
}

async function getBank(bankId: number) {
  const [b] = await query<{ id: number; name: string; accountNo: string | null }>(
    'SELECT id, name, account_no AS accountNo FROM banks WHERE id = ? AND is_active = 1',
    [id(bankId, 'Bank')],
  );
  if (!b) throw new UserError('Bank not found.');
  return b;
}

const label = (b: { name: string; accountNo: string | null }) => (b.accountNo ? `${b.name} (${b.accountNo})` : b.name);

export async function addBank(input: BankInput) {
  return runAction(async () => {
    await requirePermission('bank', 'add');
    const b = cleanBank(input);
    const [dup] = await query('SELECT id FROM banks WHERE is_active = 1 AND name = ? AND account_no <=> ?', [b.name, b.accountNo]);
    if (dup) throw new UserError(`${label(b)} is already in the Bank Ledger.`);
    await execute('INSERT INTO banks (name, account_no, branch, opening_balance) VALUES (?, ?, ?, ?)', [b.name, b.accountNo, b.branch, b.openingBalance]);
    await logActivity(undefined, 'Bank Ledger', `Added bank ${label(b)} (opening ${formatLKR(b.openingBalance)})`);
    return `${label(b)} added`;
  });
}

export async function updateBank(bankId: number, input: BankInput) {
  return runAction(async () => {
    await requirePermission('bank', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('bank.updateBank', [bankId, input]);
    if (held) return held;
    const cur = await getBank(bankId);
    const b = cleanBank(input);
    await execute('UPDATE banks SET name = ?, account_no = ?, branch = ?, opening_balance = ? WHERE id = ?', [
      b.name,
      b.accountNo,
      b.branch,
      b.openingBalance,
      cur.id,
    ]);
    await logActivity(undefined, 'Bank Ledger', `Updated bank ${label(b)}`);
    return `${label(b)} updated`;
  });
}

/** Only a bank with no transactions can be removed. */
export async function deleteBank(bankId: number) {
  return runAction(async () => {
    await requirePermission('bank', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('bank.deleteBank', [bankId]);
    if (held) return held;
    const b = await getBank(bankId);
    const [used] = await query('SELECT id FROM bank_transactions WHERE bank_id = ? LIMIT 1', [b.id]);
    if (used) throw new UserError(`${label(b)} has transactions — delete them first.`);
    await execute('DELETE FROM banks WHERE id = ?', [b.id]);
    await logActivity(undefined, 'Bank Ledger', `Removed bank ${label(b)}`);
    return `${label(b)} removed`;
  });
}

/**
 * A Bank Ledger entry.
 *  - Cash Deposit: cash taken from the Cash Ledger and paid into the bank — a "Bank Deposit" line is written in the
 *    Cash Ledger (cash goes down) and the bank goes up.
 *  - Deposit: other money into the bank (cheque, transfer…). Withdrawal: money out of the bank.
 */
export async function addBankEntry(input: {
  bankId: number;
  date: string;
  type: BankTxnType;
  amount: number | string;
  note?: string;
  /** Withdrawals: a category from Settings → Bank Categories. */
  category?: string;
}) {
  return runAction(async () => {
    await requirePermission('bank', 'add');
    const b = await getBank(input.bankId);
    const type = oneOf(input.type, ['Cash Deposit', 'Deposit', 'Withdrawal'] as const, 'entry type');
    const date = dateStr(input.date, 'Date');
    if (date > isoDate()) throw new UserError('The date cannot be in the future.');
    const amount = Math.round(num(input.amount, 'Amount', { min: 0.01 }) * 100) / 100;
    const note = text(input.note, 'Description', { max: 150 });

    // Settings → Bank Categories: a deposit may be filed as Income (optional — not every deposit is earnings);
    // a withdrawal must be filed as an Expense or Owner Drawings once any such category exists.
    let category: string | null = null;
    if (type !== 'Cash Deposit') {
      const cats = (await query<{ name: string; kind: BankCategoryKind }>('SELECT name, kind FROM bank_withdrawal_categories')).filter((c) =>
        kindFitsType(c.kind, type),
      );
      const want = text(input.category, 'Category', { max: 60 });
      const what = type === 'Deposit' ? 'income' : 'withdrawal';
      if (want) {
        category = cats.find((c) => c.name.toLowerCase() === want.toLowerCase())?.name ?? null;
        if (!category) throw new UserError(`"${want}" is not a${what === 'income' ? 'n' : ''} ${what} category — see Settings → Bank Categories.`);
        // Allowances are paid to an employee for a payroll month (deducted from that salary) — never as a loose entry.
        if (category === ALLOWANCES_CATEGORY)
          throw new UserError('Allowances are paid to an employee — pick the employee and allowance in the form so it is deducted from their salary.');
        // Same for salary advances: always recorded against an employee's payroll.
        if (category === SALARY_ADVANCE_CATEGORY)
          throw new UserError('Salary advances are paid to an employee — pick the employee in the form so it is deducted from their salary.');
        // Supplier payments are made on a supplier's bill (Purchases), so each one is filed under that supplier.
        if (category === SUPPLIER_PAYMENT_CATEGORY && type === 'Withdrawal')
          throw new UserError("Supplier payments are paid on a supplier's bill — pick the supplier and bill in the form.");
      } else if (type === 'Withdrawal' && cats.length) throw new UserError('Pick a withdrawal category (expense or owner drawings).');
    }

    // No balance check: a withdrawal may take the bank below zero (overdrawn), and a cash deposit may take cash in hand
    // below zero — both ledgers then show the negative balance.

    const description = note || (type === 'Cash Deposit' ? 'Cash deposit' : (category ?? type));
    await withTransaction(async (conn) => {
      let expenseId: number | null = null;
      if (type === 'Cash Deposit') {
        await execute(`INSERT IGNORE INTO cash_categories (name, flow, is_expense, can_be_due) VALUES ('Bank Deposit', 'out', 0, 0)`, [], conn);
        const exp = await execute(
          `INSERT INTO expenses (exp_date, category, description, amount, pay_type, status, paid_date) VALUES (?, 'Bank Deposit', ?, ?, 'Cash', 'Done', ?)`,
          [date, `Cash deposited to ${label(b)}${note ? ` — ${note}` : ''}`, amount, date],
          conn,
        );
        expenseId = exp.insertId;
      }
      await execute(
        'INSERT INTO bank_transactions (bank_id, txn_date, txn_type, amount, description, expense_id, category) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [b.id, date, type, amount, description, expenseId, category],
        conn,
      );
      await logActivity(conn, 'Bank Ledger', `${type}${category ? ` (${category})` : ''} ${formatLKR(amount)} — ${label(b)} (${date})`);
    });
    return type === 'Cash Deposit'
      ? `${formatLKR(amount)} deposited to ${label(b)} — Cash Ledger reduced`
      : `${type} of ${formatLKR(amount)} recorded for ${label(b)}`;
  });
}

/**
 * Deleting a cash deposit also removes its Cash Ledger line (the cash comes back). Deleting a customer's invoice payment
 * reverses that payment on the invoice (the amount goes back on credit) — it also needs the Invoices Edit privilege.
 */
export async function deleteBankTransaction(txnId: number) {
  return runAction(async () => {
    const user = await requirePermission('bank', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('bank.deleteBankTransaction', [txnId]);
    if (held) return held;
    const [t] = await query<{
      id: number;
      amount: number;
      type: string;
      expenseId: number | null;
      paymentId: number | null;
      payrollId: number | null;
      allowancePaymentId: number | null;
      purchasePaymentId: number | null;
      salaryAdvanceId: number | null;
      bank: string;
    }>(
      `SELECT t.id, t.amount, t.txn_type AS type, t.expense_id AS expenseId, t.invoice_payment_id AS paymentId, t.payroll_record_id AS payrollId,
              (SELECT ap.id FROM allowance_payments ap WHERE ap.bank_txn_id = t.id) AS allowancePaymentId, t.purchase_payment_id AS purchasePaymentId,
              t.salary_advance_id AS salaryAdvanceId, b.name AS bank
       FROM bank_transactions t JOIN banks b ON b.id = t.bank_id WHERE t.id = ?`,
      [id(txnId, 'Transaction')],
    );
    if (!t) throw new UserError('Transaction not found.');
    if (t.paymentId) {
      if (!hasPerm(user.permissions, 'billing', 'edit'))
        throw new UserError('This is a customer payment on an invoice — deleting it reverses the payment, which needs the Invoices Edit privilege.');
      const r = await withTransaction((conn) => reverseInvoicePayment(conn, t.paymentId!));
      return `Payment of ${formatLKR(r.amount)} on ${r.invoiceNumber} reversed — ${r.invoiceNumber} is now ${r.status}`;
    }
    if (t.salaryAdvanceId) {
      // A salary advance paid from this bank: the advance goes too (no longer deducted from the salary).
      if (!hasPerm(user.permissions, 'payroll', 'delete'))
        throw new UserError('This is a salary advance — deleting it also removes it from Staff & Payroll, which needs the Payroll Delete privilege.');
      const r = await withTransaction((conn) => removeSalaryAdvance(conn, t.salaryAdvanceId!));
      return `Salary advance of ${formatLKR(r.amount)} to ${r.name} deleted — it is no longer deducted from the salary`;
    }
    if (t.purchasePaymentId) {
      // A supplier bill paid from this bank: the payment goes too (the bill's balance is owed again).
      if (!hasPerm(user.permissions, 'purchases', 'edit'))
        throw new UserError('This is a supplier payment — deleting it also removes it from the supplier invoice, which needs the Purchases Edit privilege.');
      const r = await withTransaction((conn) => removeSupplierPayment(conn, t.purchasePaymentId!));
      return `${r.method} payment of ${formatLKR(r.amount)} to ${r.supplier} deleted — it is owed on the supplier invoice again`;
    }
    if (t.allowancePaymentId) {
      // An allowance paid from this bank: the payment goes too (no longer deducted from the salary).
      if (!hasPerm(user.permissions, 'payroll', 'delete'))
        throw new UserError('This is an allowance payment — deleting it also removes it from Staff & Payroll, which needs the Payroll Delete privilege.');
      const r = await withTransaction((conn) => removeAllowancePayment(conn, t.allowancePaymentId!));
      return `${r.allowance} allowance payment to ${r.name} deleted — it is no longer deducted from the salary`;
    }
    if (t.payrollId) {
      // A salary paid from this bank: deleting it marks that salary unpaid again (payslip unlocked).
      if (!hasPerm(user.permissions, 'payroll', 'edit'))
        throw new UserError('This is a salary payment — deleting it marks the salary unpaid again, which needs the Payroll Edit privilege.');
      const who = await withTransaction(async (conn) => {
        const [p] = await query<{ name: string; month: string }>(
          'SELECT s.full_name AS name, p.payroll_month AS month FROM payroll_records p JOIN staff s ON s.id = p.staff_id WHERE p.id = ? FOR UPDATE',
          [t.payrollId],
          conn,
        );
        await execute('DELETE FROM bank_transactions WHERE id = ?', [t.id], conn);
        await execute(
          'UPDATE payroll_records SET is_paid = 0, paid_at = NULL, net_payable = NULL, pay_method = NULL, bank_id = NULL WHERE id = ?',
          [t.payrollId],
          conn,
        );
        await logActivity(conn, 'Payroll', `Salary payment of ${formatLKR(t.amount)} to ${p?.name} (${p?.month}) reversed from ${t.bank} — marked unpaid`);
        return p;
      });
      return `Salary payment reversed — ${who?.name}'s ${who?.month} salary is unpaid again`;
    }
    await withTransaction(async (conn) => {
      await execute('DELETE FROM bank_transactions WHERE id = ?', [t.id], conn);
      if (t.expenseId) await execute('DELETE FROM expenses WHERE id = ?', [t.expenseId], conn);
      await logActivity(conn, 'Bank Ledger', `Deleted ${t.type} of ${formatLKR(t.amount)} from ${t.bank}`);
    });
    return `${t.type} deleted${t.expenseId ? ' — the cash is back in the Cash Ledger' : ''}`;
  });
}

/** Banks offered on invoice payments (Card / Bank Transfer). Signed-in users only. */
export async function listPaymentBanks(): Promise<{ id: number; label: string }[]> {
  if (!(await getSessionUser())) return [];
  const rows = await query<{ id: number; name: string; accountNo: string | null }>(
    'SELECT id, name, account_no AS accountNo FROM banks WHERE is_active = 1 ORDER BY name',
  );
  return rows.map((b) => ({ id: b.id, label: label(b) }));
}
