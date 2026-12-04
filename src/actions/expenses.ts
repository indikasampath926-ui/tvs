'use server';

import { execute, logActivity, query } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR } from '@/lib/format';
import type { PayStatus } from '@/lib/types';

const STATUSES: readonly PayStatus[] = ['Pending', 'In Progress', 'Done'];

export interface ExpenseInput {
  date: string;
  /** A category from Settings → Cash Categories. */
  category?: string;
  description: string;
  amount: number | string;
  payType: 'Cash' | 'Due';
  /** Due payments: date it should be paid by (optional). */
  dueDate?: string;
}

/** Add a Petty Cash Book entry. Cash = done now; Due = to pay later (Pending), if the category allows it. */
export async function addExpense(input: ExpenseInput) {
  return runAction(async () => {
    const date = dateStr(input.date, 'Date');
    const categoryName = text(input.category || 'Expense', 'Category', { required: true, max: 40 });
    const [cat] = await query<{ name: string; flow: string; canBeDue: number }>(
      'SELECT name, flow, can_be_due AS canBeDue FROM cash_categories WHERE name = ?',
      [categoryName],
    );
    if (!cat) throw new UserError(`Unknown category "${categoryName}" — add it in Settings → Cash Categories.`);
    const description = text(input.description, 'Description', { required: true, max: 200 });
    const amount = num(input.amount, 'Amount', { min: 0.01 });
    let payType = oneOf(input.payType, ['Cash', 'Due'] as const, 'payment type');
    if (!cat.canBeDue || cat.flow === 'in') payType = 'Cash';
    const dueDate = payType === 'Due' && input.dueDate ? dateStr(input.dueDate, 'Due date') : null;
    await execute(
      'INSERT INTO expenses (exp_date, category, description, amount, pay_type, due_date, status, paid_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [date, cat.name, description, amount, payType, dueDate, payType === 'Cash' ? 'Done' : 'Pending', payType === 'Cash' ? date : null],
    );
    const kind = cat.flow === 'in' ? `Cash in (${cat.name})` : payType === 'Due' ? `Due — ${cat.name}` : cat.name;
    await logActivity(undefined, 'Cash Book', `Petty cash — ${kind}: ${description} ${formatLKR(amount)} (${date})`);
    return cat.flow === 'in' ? 'Cash in recorded' : payType === 'Due' ? 'Due payment added' : `${cat.name} recorded`;
  });
}

/** Change a due payment's status (Done records today as the paid date). */
export async function setExpenseStatus(expenseId: number, status: PayStatus) {
  return runAction(async () => {
    const eid = id(expenseId, 'Expense');
    const st = oneOf(status, STATUSES, 'status');
    const [e] = await query<{ description: string; amount: number }>('SELECT description, amount FROM expenses WHERE id = ?', [eid]);
    if (!e) throw new UserError('Expense not found.');
    await execute(`UPDATE expenses SET status = ?, paid_date = ${st === 'Done' ? 'COALESCE(paid_date, CURDATE())' : 'NULL'} WHERE id = ?`, [st, eid]);
    await logActivity(undefined, 'Cash Book', `Due payment "${e.description}" (${formatLKR(e.amount)}) marked ${st}`);
    return `Marked ${st}`;
  });
}

export async function deleteExpense(expenseId: number) {
  return runAction(async () => {
    const eid = id(expenseId, 'Expense');
    const [e] = await query<{ description: string; amount: number }>('SELECT description, amount FROM expenses WHERE id = ?', [eid]);
    if (!e) throw new UserError('Expense not found.');
    await execute('DELETE FROM expenses WHERE id = ?', [eid]);
    await logActivity(undefined, 'Cash Book', `Deleted expense "${e.description}" (${formatLKR(e.amount)})`);
    return 'Expense deleted';
  });
}
