// Salary advances (Staff & Payroll → a staff member → Salary Advances). Server-side only.
import { execute, logActivity, query } from '@/lib/db';
import { UserError } from '@/lib/action-utils';
import { formatLKR, monthLabel } from '@/lib/format';

type Conn = Parameters<typeof query>[2];

/** Advances and deductions are locked once that month's salary is paid (the payslip deducted them). */
export async function assertAdvanceMonthOpen(staffId: number, date: string, name: string, conn?: Conn) {
  const [p] = await query<{ isPaid: number }>(
    'SELECT is_paid AS isPaid FROM payroll_records WHERE staff_id = ? AND payroll_month = ?',
    [staffId, date.slice(0, 7)],
    conn,
  );
  if (p?.isPaid) throw new UserError(`${name}'s salary for ${monthLabel(date.slice(0, 7))} is already paid — advances and deductions for that month are locked.`);
}

/**
 * Delete a salary advance together with its Bank Ledger withdrawal (an advance paid from a bank); a cash advance simply
 * leaves the Cash Ledger. No longer deducted from the salary. Refused once that month's salary is paid. Call inside a transaction.
 */
export async function removeSalaryAdvance(conn: Conn, advanceId: number) {
  const [a] = await query<{ staffId: number; name: string; date: string; amount: number; method: string; bank: string | null }>(
    `SELECT sa.staff_id AS staffId, s.full_name AS name, sa.adv_date AS date, sa.amount, sa.pay_method AS method,
            (SELECT b.name FROM bank_transactions t JOIN banks b ON b.id = t.bank_id WHERE t.salary_advance_id = sa.id) AS bank
     FROM salary_advances sa JOIN staff s ON s.id = sa.staff_id WHERE sa.id = ? FOR UPDATE`,
    [advanceId],
    conn,
  );
  if (!a) throw new UserError('Advance not found.');
  await assertAdvanceMonthOpen(a.staffId, a.date, a.name, conn);
  await execute('DELETE FROM bank_transactions WHERE salary_advance_id = ?', [advanceId], conn);
  await execute('DELETE FROM salary_advances WHERE id = ?', [advanceId], conn);
  await logActivity(
    conn,
    'Payroll',
    `Deleted salary advance of ${formatLKR(Number(a.amount))} to ${a.name} on ${a.date}${a.bank ? ` (taken off ${a.bank} in the Bank Ledger)` : ''}`,
  );
  return { name: a.name, amount: Number(a.amount), bank: a.bank };
}
