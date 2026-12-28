// Payroll allowances (Staff & Payroll → Allowances). Server-side only.
import { execute, logActivity, query } from '@/lib/db';
import { UserError } from '@/lib/action-utils';
import { formatLKR, monthLabel } from '@/lib/format';
import { allowanceDefault } from '@/lib/payroll';
import type { AllowanceCalc, PayrollAllowance } from '@/lib/types';

type Conn = Parameters<typeof query>[2];
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Each staff member's allowances for a month.
 *  - Not paid yet: the active allowance types assigned to them — the amount changed on the payslip, else their own rate,
 *    else the type's default rate. (A type they were paid separately this month stays on, so the payment is accounted for.)
 *    A per-working-day type is that rate × the days they worked this month in Attendance (Present = 1, Half Day = ½),
 *    so nothing accrues for absent / leave / unmarked days. A Manual / Discretionary type accrues nothing: its amount is what was paid.
 *  - Paid: exactly the amounts stored when the salary was paid (later changes to rates don't alter a paid payslip).
 * `paid` = what was already paid out separately this month (Allowances → Pay); it is deducted from the salary.
 */
export async function resolveAllowances(
  month: string,
  staff: { staffId: number; baseSalary: number; isPaid: boolean }[],
  conn?: Conn,
): Promise<Map<number, PayrollAllowance[]>> {
  const out = new Map<number, PayrollAllowance[]>();
  if (!staff.length) return out;
  const ids = staff.map((s) => s.staffId);
  const [types, stored, assigned, payments, attendance] = await Promise.all([
    query<{ id: number; name: string; calc: AllowanceCalc; rate: number; active: number }>(
      'SELECT id, name, calc, default_rate AS rate, is_active AS active FROM allowance_types ORDER BY name',
      [],
      conn,
    ),
    query<{ staffId: number; allowanceId: number; amount: number }>(
      'SELECT staff_id AS staffId, allowance_id AS allowanceId, amount FROM payroll_allowances WHERE payroll_month = ? AND staff_id IN (?)',
      [month, ids],
      conn,
    ),
    query<{ staffId: number; allowanceId: number; rate: number | null }>(
      'SELECT staff_id AS staffId, allowance_id AS allowanceId, rate FROM staff_allowances WHERE staff_id IN (?)',
      [ids],
      conn,
    ),
    query<{ staffId: number; allowanceId: number; paid: number }>(
      `SELECT staff_id AS staffId, allowance_id AS allowanceId, SUM(amount) AS paid FROM allowance_payments
       WHERE pay_month = ? AND staff_id IN (?) GROUP BY staff_id, allowance_id`,
      [month, ids],
      conn,
    ),
    query<{ staffId: number; present: number; halfDay: number }>(
      `SELECT staff_id AS staffId, SUM(status = 'Present') AS present, SUM(status = 'Half Day') AS halfDay FROM staff_attendance
       WHERE att_date >= ? AND att_date < ? + INTERVAL 1 MONTH AND staff_id IN (?) GROUP BY staff_id`,
      [`${month}-01`, `${month}-01`, ids],
      conn,
    ),
  ]);
  const key = (s: number, a: number) => `${s}:${a}`;
  const storedMap = new Map(stored.map((r) => [key(r.staffId, r.allowanceId), Number(r.amount)]));
  const assignedMap = new Map(assigned.map((r) => [key(r.staffId, r.allowanceId), r.rate === null ? null : Number(r.rate)]));
  const paidMap = new Map(payments.map((r) => [key(r.staffId, r.allowanceId), round2(Number(r.paid))]));
  const daysWorked = new Map(attendance.map((r) => [r.staffId, Number(r.present) + Number(r.halfDay) / 2]));
  for (const s of staff) {
    const list: PayrollAllowance[] = [];
    for (const t of types) {
      const k = key(s.staffId, t.id);
      const on = assignedMap.has(k) && Boolean(t.active);
      const paid = paidMap.get(k) ?? 0;
      const manual = t.calc === 'manual';
      const days = t.calc === 'daily' ? (daysWorked.get(s.staffId) ?? 0) : null;
      const def = round2(allowanceDefault(t.calc, assignedMap.get(k) ?? Number(t.rate), s.baseSalary, days ?? 0));
      if (s.isPaid) {
        if (storedMap.has(k) || paid) list.push({ allowanceId: t.id, name: t.name, amount: storedMap.get(k) ?? paid, defaultAmount: def, paid, days, manual });
      } else if (on || paid) {
        // A payment above what has accrued (an Admin's custom amount) raises the allowance to what was paid.
        const amount = storedMap.get(k) ?? (on ? def : paid);
        list.push({ allowanceId: t.id, name: t.name, amount: Math.max(amount, paid), defaultAmount: def, paid, days, manual });
      }
    }
    out.set(s.staffId, list);
  }
  return out;
}

export const allowanceTotal = (list: PayrollAllowance[]) => round2(list.reduce((sum, a) => sum + a.amount, 0));
/** Allowances already paid out separately this month (deducted from the salary, so nothing is paid twice). */
export const allowancesPaidTotal = (list: PayrollAllowance[]) => round2(list.reduce((sum, a) => sum + a.paid, 0));

/**
 * Remove an allowance payment together with its Cash Ledger line or Bank Ledger withdrawal.
 * Refused once that month's salary is paid (the payslip deducted it). Call inside a transaction.
 */
export async function removeAllowancePayment(conn: Conn, paymentId: number) {
  const [p] = await query<{
    id: number;
    staffId: number;
    name: string;
    allowance: string;
    month: string;
    amount: number;
    method: string;
    expenseId: number | null;
    bankTxnId: number | null;
  }>(
    `SELECT ap.id, ap.staff_id AS staffId, s.full_name AS name, t.name AS allowance, ap.pay_month AS month, ap.amount, ap.method,
            ap.expense_id AS expenseId, ap.bank_txn_id AS bankTxnId
     FROM allowance_payments ap JOIN staff s ON s.id = ap.staff_id JOIN allowance_types t ON t.id = ap.allowance_id
     WHERE ap.id = ? FOR UPDATE`,
    [paymentId],
    conn,
  );
  if (!p) throw new UserError('Allowance payment not found.');
  const [rec] = await query<{ isPaid: number }>(
    'SELECT is_paid AS isPaid FROM payroll_records WHERE staff_id = ? AND payroll_month = ?',
    [p.staffId, p.month],
    conn,
  );
  if (rec?.isPaid)
    throw new UserError(`${p.name}'s salary for ${monthLabel(p.month)} is already paid (this allowance was deducted on it) — the payment is locked.`);
  await execute('DELETE FROM allowance_payments WHERE id = ?', [p.id], conn);
  if (p.expenseId) await execute('DELETE FROM expenses WHERE id = ?', [p.expenseId], conn);
  if (p.bankTxnId) await execute('DELETE FROM bank_transactions WHERE id = ?', [p.bankTxnId], conn);
  await logActivity(
    conn,
    'Payroll',
    `Deleted ${p.allowance} allowance payment of ${formatLKR(Number(p.amount))} to ${p.name} (${monthLabel(p.month)}, ${p.method})`,
  );
  return { name: p.name, allowance: p.allowance, amount: Number(p.amount), method: p.method };
}
