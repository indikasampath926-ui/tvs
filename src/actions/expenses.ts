'use server';

import { execute, logActivity, query } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR } from '@/lib/format';
import type { PayStatus } from '@/lib/types';

const STATUSES: readonly PayStatus[] = ['Pending', 'In Progress', 'Done'];

export interface ExpenseInput {
  date: string;
  description: string;
  amount: number | string;
  payType: 'Cash' | 'Due';
  /** Due payments: date it should be paid by (optional). */
  dueDate?: string;
}

/** Add a Cash Book entry: Cash = paid now (Done); Due = to pay later (Pending). */
export async function addExpense(input: ExpenseInput) {
  return runAction(async () => {
    const date = dateStr(input.date, 'Date');
    const description = text(input.description, 'Description', { required: true, max: 200 });
    const amount = num(input.amount, 'Amount', { min: 0.01 });
    const payType = oneOf(input.payType, ['Cash', 'Due'] as const, 'payment type');
    const dueDate = payType === 'Due' && input.dueDate ? dateStr(input.dueDate, 'Due date') : null;
    await execute(
      'INSERT INTO expenses (exp_date, description, amount, pay_type, due_date, status, paid_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [date, description, amount, payType, dueDate, payType === 'Cash' ? 'Done' : 'Pending', payType === 'Cash' ? date : null],
    );
    await logActivity(undefined, 'Cash Book', `${payType === 'Cash' ? 'Cash payment' : 'Due payment'}: ${description} ${formatLKR(amount)} (${date})`);
    return payType === 'Cash' ? 'Cash payment recorded' : 'Due payment added';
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
