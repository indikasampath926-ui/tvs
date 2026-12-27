'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { removeAllowancePayment } from '@/lib/allowances';
import { hasPerm } from '@/lib/permissions';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { getCashOpening } from '@/lib/data';
import { formatLKR } from '@/lib/format';
import { ALLOWANCES_CATEGORY, type PayStatus } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';
import { SUPPLIER_PAYMENT_CATEGORY } from '@/lib/supplier-accounts';

const STATUSES: readonly PayStatus[] = ['Pending', 'In Progress', 'Done'];

export interface ExpenseInput {
  date: string;
  /** A category from Settings → Cash Categories. */
  category?: string;
  /** Optional sub category of that category. */
  subcategory?: string;
  description: string;
  amount: number | string;
  payType: 'Cash' | 'Due';
  /** Due payments: date it should be paid by (optional). */
  dueDate?: string;
}

/** Add a Cash Ledger entry. Cash = done now; Due = to pay later (Pending), if the category allows it. */
export async function addExpense(input: ExpenseInput) {
  return runAction(async () => {
    await requirePermission('cashbook', 'add');
    const date = dateStr(input.date, 'Date');
    const categoryName = text(input.category || 'Expense', 'Category', { required: true, max: 40 });
    const [cat] = await query<{ id: number; name: string; flow: string; canBeDue: number }>(
      'SELECT id, name, flow, can_be_due AS canBeDue FROM cash_categories WHERE name = ?',
      [categoryName],
    );
    if (!cat) throw new UserError(`Unknown category "${categoryName}" — add it in Settings → Cash Categories.`);
    // Allowances are paid to an employee for a payroll month (deducted from that salary) — never as a loose entry.
    if (cat.name === ALLOWANCES_CATEGORY)
      throw new UserError('Allowances are paid to an employee — pick "Staff Allowance (pay an employee)" so it is deducted from their salary.');
    // Supplier payments are made against a supplier's bill, so each one is filed under that supplier.
    if (cat.name === SUPPLIER_PAYMENT_CATEGORY)
      throw new UserError('Supplier payments are paid on a supplier\'s bill — pick "Supplier Payment (pay a supplier\'s bill)" and choose the supplier.');
    const subName = text(input.subcategory ?? '', 'Sub category', { max: 60 });
    let subcategory: string | null = null;
    if (subName) {
      const [sub] = await query<{ name: string }>('SELECT name FROM cash_subcategories WHERE category_id = ? AND name = ?', [cat.id, subName]);
      if (!sub) throw new UserError(`"${subName}" is not a sub category of ${cat.name}.`);
      subcategory = sub.name;
    }
    // Optional — when left empty the sub category / category name is used.
    const description = text(input.description, 'Description', { max: 200 }) || subcategory || cat.name;
    const amount = num(input.amount, 'Amount', { min: 0.01 });
    let payType = oneOf(input.payType, ['Cash', 'Due'] as const, 'payment type');
    if (!cat.canBeDue || cat.flow === 'in') payType = 'Cash';
    const dueDate = payType === 'Due' && input.dueDate ? dateStr(input.dueDate, 'Due date') : null;
    await execute(
      'INSERT INTO expenses (exp_date, category, subcategory, description, amount, pay_type, due_date, status, paid_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [date, cat.name, subcategory, description, amount, payType, dueDate, payType === 'Cash' ? 'Done' : 'Pending', payType === 'Cash' ? date : null],
    );
    const catLabel = subcategory ? `${cat.name} › ${subcategory}` : cat.name;
    const kind = cat.flow === 'in' ? `Cash in (${catLabel})` : payType === 'Due' ? `Due — ${catLabel}` : catLabel;
    await logActivity(undefined, 'Cash Ledger', `Cash Ledger — ${kind}: ${description} ${formatLKR(amount)} (${date})`);
    return cat.flow === 'in' ? 'Cash in recorded' : payType === 'Due' ? 'Due payment added' : `${cat.name} recorded`;
  });
}

/** Change a due payment's status (Done records today as the paid date). */
export async function setExpenseStatus(expenseId: number, status: PayStatus) {
  return runAction(async () => {
    await requirePermission('cashbook', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('expenses.setExpenseStatus', [expenseId, status]);
    if (held) return held;
    const eid = id(expenseId, 'Expense');
    const st = oneOf(status, STATUSES, 'status');
    const [e] = await query<{ description: string; amount: number }>('SELECT description, amount FROM expenses WHERE id = ?', [eid]);
    if (!e) throw new UserError('Expense not found.');
    await execute(`UPDATE expenses SET status = ?, paid_date = ${st === 'Done' ? 'COALESCE(paid_date, CURDATE())' : 'NULL'} WHERE id = ?`, [st, eid]);
    await logActivity(undefined, 'Cash Ledger', `Due payment "${e.description}" (${formatLKR(e.amount)}) marked ${st}`);
    return `Marked ${st}`;
  });
}

export async function deleteExpense(expenseId: number) {
  return runAction(async () => {
    const user = await requirePermission('cashbook', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('expenses.deleteExpense', [expenseId]);
    if (held) return held;
    const eid = id(expenseId, 'Expense');
    const [e] = await query<{ description: string; amount: number }>('SELECT description, amount FROM expenses WHERE id = ?', [eid]);
    if (!e) throw new UserError('Expense not found.');
    // An allowance paid in cash (Staff & Payroll → Allowances): the payment goes with it.
    const [ap] = await query<{ id: number }>('SELECT id FROM allowance_payments WHERE expense_id = ?', [eid]);
    if (ap) {
      if (!hasPerm(user.permissions, 'payroll', 'delete'))
        throw new UserError('This is an allowance payment — deleting it also removes it from Staff & Payroll, which needs the Payroll Delete privilege.');
      const r = await withTransaction((conn) => removeAllowancePayment(conn, ap.id));
      return `${r.allowance} allowance payment to ${r.name} deleted — it is no longer deducted from the salary`;
    }
    // A cash deposit's bank line goes with it.
    await execute('DELETE FROM bank_transactions WHERE expense_id = ?', [eid]);
    await execute('DELETE FROM expenses WHERE id = ?', [eid]);
    await logActivity(undefined, 'Cash Ledger', `Deleted expense "${e.description}" (${formatLKR(e.amount)})`);
    return 'Expense deleted';
  });
}

/** Hand Over Cash button: takes out all the cash in hand on the day, so the cash ledger balance is 0 afterwards. */
export async function handOverCash(input: { date: string; note?: string }) {
  return runAction(async () => {
    await requirePermission('cashbook', 'add');
    const date = dateStr(input.date, 'Date');
    const note = text(input.note ?? '', 'Note', { max: 150 });
    // Closing balance of the day = cash before the next day.
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const amount = Math.round((await getCashOpening(next.toISOString().slice(0, 10))) * 100) / 100;
    if (amount <= 0) throw new UserError('There is no cash in hand to hand over.');
    await execute(`INSERT IGNORE INTO cash_categories (name, flow, is_expense, can_be_due) VALUES ('Cash Handover', 'out', 0, 0)`);
    const description = `Cash handed over to owner${note ? ` — ${note}` : ''}`;
    await execute(
      `INSERT INTO expenses (exp_date, category, description, amount, pay_type, status, paid_date) VALUES (?, 'Cash Handover', ?, ?, 'Cash', 'Done', ?)`,
      [date, description, amount, date],
    );
    await logActivity(undefined, 'Cash Ledger', `${description}: ${formatLKR(amount)} (${date})`);
    return `${formatLKR(amount)} handed over — cash in hand is now 0`;
  });
}
