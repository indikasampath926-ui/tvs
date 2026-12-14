'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, monthStr, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR, monthLabel } from '@/lib/format';
import { ADVANCES_SQL, LABOR_EARNINGS_SQL, calcNetSalary } from '@/lib/payroll';
import { allowanceTotal, allowancesPaidTotal, resolveAllowances } from '@/lib/allowances';
import type { SalaryPayMethod } from '@/lib/types';

export interface StaffInput {
  employeeNo?: string;
  name: string;
  role: string;
  phone?: string;
  baseSalary: number | string;
  overtimeRate: number | string;
  /** Fixed share (%) of a job's labour charge; empty = typed on each invoice. */
  laborPct?: number | string | null;
}

export interface PayrollInput {
  workingDays: number | string;
  overtimeHours: number | string;
  commissionBonus: number | string;
  /** Not edited here any more — advances are recorded date-wise (addSalaryAdvance). */
  advances?: number | string;
  /** This month's allowance amounts (Allowances tab); an amount equal to the default is not stored. */
  allowances?: { allowanceId: number; amount: number | string }[];
}

export interface SalaryPayment {
  /** Cash → Cash Ledger (cash out); Bank → a Bank Ledger withdrawal from bankId. */
  method: SalaryPayMethod;
  bankId?: number | null;
}

export async function addStaff(input: StaffInput) {
  return runAction(async () => {
    await requirePermission('payroll', 'add');
    const name = text(input.name, 'Full name', { required: true, max: 120 });
    const role = text(input.role, 'Role', { required: true, max: 60 });
    const employeeNo = await cleanEmployeeNo(input.employeeNo);
    const res = await execute(
      'INSERT INTO staff (employee_no, full_name, role, phone, base_salary, overtime_rate, labor_share_pct) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        employeeNo,
        name,
        role,
        text(input.phone, 'Phone', { max: 20 }) || null,
        num(input.baseSalary, 'Base salary', { min: 0 }),
        num(input.overtimeRate || 0, 'Overtime rate', { min: 0 }),
        cleanPct(input.laborPct),
      ],
    );
    await reserveEmployeeNo(employeeNo, res.insertId);
    await logActivity(undefined, 'Payroll', `Added new staff member ${name} (${role})`);
    return `Added ${name} to staff payroll`;
  });
}

/**
 * Employee number: trimmed, upper-case; empty = null.
 * A number ever given to someone else (even a resigned employee, or a number since changed) is never reused.
 */
async function cleanEmployeeNo(v: unknown, exceptId?: number): Promise<string | null> {
  const no = text(v, 'Employee No.', { max: 20 }).toUpperCase();
  if (!no) return null;
  const [dup] = await query<{ name: string; active: number }>(
    `SELECT s.full_name AS name, s.is_active AS active FROM staff s
     WHERE s.id <> ? AND (s.employee_no = ? OR s.id IN (SELECT staff_id FROM employee_numbers WHERE employee_no = ?))
     LIMIT 1`,
    [exceptId ?? 0, no, no],
  );
  if (dup)
    throw new UserError(
      `Employee No. ${no} was already given to ${dup.name}${dup.active ? '' : ' (resigned)'}. Numbers are never reused - enter a new Employee No.`,
    );
  return no;
}

/** Records a number as used for good. */
async function reserveEmployeeNo(no: string | null, staffId: number) {
  if (no) await execute('INSERT IGNORE INTO employee_numbers (employee_no, staff_id) VALUES (?, ?)', [no, staffId]);
}

/** Resigned staff leave the payroll and mechanic lists; their record and Employee No. stay (the number is never given out again). */
export async function markStaffResigned(staffId: number) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const s = await getStaffMember(staffId);
    await execute('UPDATE staff SET is_active = 0 WHERE id = ?', [s.id]);
    await logActivity(undefined, 'Payroll', 'Marked ' + s.name + ' as resigned');
    return s.name + ' marked as resigned. If they join again, add them with a new Employee No.';
  });
}

/** Set (or clear) a staff member's employee number. */
export async function setStaffEmployeeNo(staffId: number, employeeNo: string) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const s = await getStaffMember(staffId);
    const no = await cleanEmployeeNo(employeeNo, s.id);
    await execute('UPDATE staff SET employee_no = ? WHERE id = ?', [no, s.id]);
    await reserveEmployeeNo(no, s.id);
    await logActivity(undefined, 'Payroll', no ? 'Set Employee No. for ' + s.name + ' to ' + no : 'Cleared Employee No. for ' + s.name);
    return no ? s.name + "'s Employee No. is now " + no : 'Employee No. cleared for ' + s.name;
  });
}

/** Fixed labour % (0–100, up to 2 decimals) or null when left empty. */
function cleanPct(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  return Math.round(num(v, 'Fixed labour %', { min: 0, max: 100 }) * 100) / 100;
}

/** Set (or clear) a staff member's fixed share of the labour charge. */
export async function setStaffLaborPct(staffId: number, pct: number | string | null) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const s = await getStaffMember(staffId);
    const value = cleanPct(pct);
    await execute('UPDATE staff SET labor_share_pct = ? WHERE id = ?', [value, s.id]);
    await logActivity(
      undefined,
      'Payroll',
      value === null ? 'Cleared fixed labour % for ' + s.name : 'Set fixed labour % for ' + s.name + ' to ' + value + '%',
    );
    return value === null ? 'Fixed labour % cleared for ' + s.name : s.name + ' now gets ' + value + '% of the labour charge';
  });
}

async function getStaffMember(staffId: number) {
  const [s] = await query<{ id: number; name: string }>('SELECT id, full_name AS name FROM staff WHERE id = ?', [id(staffId, 'Staff member')]);
  if (!s) throw new UserError('Staff member not found.');
  return s;
}

export async function savePayroll(staffId: number, month: string, input: PayrollInput) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const s = await getStaffMember(staffId);
    const m = monthStr(month);
    const [existing] = await query<{ isPaid: number }>('SELECT is_paid AS isPaid FROM payroll_records WHERE staff_id = ? AND payroll_month = ?', [s.id, m]);
    if (existing?.isPaid) throw new UserError(`${s.name}'s salary for ${monthLabel(m)} is already paid and locked.`);

    await execute(
      `INSERT INTO payroll_records (staff_id, payroll_month, working_days, overtime_hours, commission_bonus, advances_deducted)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE working_days = VALUES(working_days), overtime_hours = VALUES(overtime_hours),
         commission_bonus = VALUES(commission_bonus)`,
      [
        s.id,
        m,
        num(input.workingDays || 0, 'Working days', { min: 0, max: 31, int: true }),
        num(input.overtimeHours || 0, 'Overtime hours', { min: 0, max: 744 }),
        num(input.commissionBonus || 0, 'Commission / bonus', { min: 0 }),
        0, // new record: no earlier typed advance; dated advances are added separately
      ],
    );
    // Allowances: store only amounts changed from the default (so a default change still follows on this payslip).
    if (input.allowances?.length) {
      const [st] = await query<{ base: number }>('SELECT base_salary AS base FROM staff WHERE id = ?', [s.id]);
      const current = (await resolveAllowances(m, [{ staffId: s.id, baseSalary: Number(st.base), isPaid: false }])).get(s.id) ?? [];
      for (const a of input.allowances) {
        const type = current.find((c) => c.allowanceId === Number(a.allowanceId));
        if (!type) throw new UserError('An allowance on this payslip no longer exists — reload the page.');
        const amount = Math.round(num(a.amount || 0, `${type.name} amount`, { min: 0 }) * 100) / 100;
        if (amount < type.paid)
          throw new UserError(`${formatLKR(type.paid)} of ${type.name} was already paid to ${s.name} this month — the allowance can't be less than that.`);
        if (amount === type.defaultAmount) {
          await execute('DELETE FROM payroll_allowances WHERE staff_id = ? AND payroll_month = ? AND allowance_id = ?', [s.id, m, type.allowanceId]);
        } else {
          await execute(
            `INSERT INTO payroll_allowances (staff_id, payroll_month, allowance_id, amount) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE amount = VALUES(amount)`,
            [s.id, m, type.allowanceId, amount],
          );
        }
      }
    }
    await logActivity(undefined, 'Payroll', `Updated ${monthLabel(m)} payroll figures for ${s.name}`);
    return `Payroll updated for ${s.name}`;
  });
}

/**
 * Pay a month's salary (basic + OT + allowances + labour + bonus − advances − allowances already paid separately) and lock the payslip.
 * Cash → shown in the Cash Ledger as a Salary Payment. Bank → a Bank Ledger withdrawal (category "Salaries") from that bank,
 * not counted as cash. The allowances paid are stored with the payslip.
 */
export async function markSalaryPaid(staffId: number, month: string, payment: SalaryPayment = { method: 'Cash' }) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const m = monthStr(month);
    const method = oneOf(payment?.method, ['Cash', 'Bank'] as const, 'payment method');
    return withTransaction(async (conn) => {
      const [row] = await query<{
        id: number;
        name: string;
        baseSalary: number;
        overtimeRate: number;
        overtimeHours: number | null;
        commissionBonus: number | null;
        advances: number | null;
        laborEarnings: number;
        isPaid: number | null;
      }>(
        `SELECT s.id, s.full_name AS name, s.base_salary AS baseSalary, s.overtime_rate AS overtimeRate,
                p.overtime_hours AS overtimeHours, p.commission_bonus AS commissionBonus,
                ${ADVANCES_SQL} AS advances, p.is_paid AS isPaid,
                ${LABOR_EARNINGS_SQL} AS laborEarnings
         FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
         WHERE s.id = ? FOR UPDATE`,
        [m, m, m, m, id(staffId, 'Staff member')],
        conn,
      );
      if (!row) throw new UserError('Staff member not found.');
      if (row.isPaid) throw new UserError(`${row.name} has already been paid for ${monthLabel(m)}.`);

      // This month's allowances, stored with the payslip as paid.
      const allowances = (await resolveAllowances(m, [{ staffId: row.id, baseSalary: Number(row.baseSalary), isPaid: false }], conn)).get(row.id) ?? [];
      const { net } = calcNetSalary({
        allowanceTotal: allowanceTotal(allowances),
        allowancesPaid: allowancesPaidTotal(allowances),
        baseSalary: row.baseSalary,
        overtimeRate: row.overtimeRate,
        overtimeHours: row.overtimeHours ?? 0,
        commissionBonus: row.commissionBonus ?? 0,
        laborEarnings: Number(row.laborEarnings) || 0,
        advances: Number(row.advances) || 0,
      });
      // From a bank: it must be one of the shop's banks, with enough in it.
      let bank: { id: number; name: string } | null = null;
      if (method === 'Bank') {
        const [b] = await query<{ id: number; name: string; balance: number }>(
          `SELECT b.id, b.name, b.opening_balance + COALESCE((SELECT SUM(CASE WHEN t.txn_type = 'Withdrawal' THEN -t.amount ELSE t.amount END)
                   FROM bank_transactions t WHERE t.bank_id = b.id), 0) AS balance
           FROM banks b WHERE b.id = ? AND b.is_active = 1`,
          [id(payment.bankId, 'Bank')],
          conn,
        );
        if (!b) throw new UserError('Pick the bank the salary is paid from.');
        if (net > Number(b.balance)) throw new UserError(`Only ${formatLKR(Number(b.balance))} in ${b.name} — the salary is ${formatLKR(net)}.`);
        bank = b;
      }

      await execute(
        `INSERT INTO payroll_records (staff_id, payroll_month, net_payable, is_paid, paid_at, pay_method, bank_id)
         VALUES (?, ?, ?, 1, NOW(), ?, ?)
         ON DUPLICATE KEY UPDATE net_payable = VALUES(net_payable), is_paid = 1, paid_at = NOW(), pay_method = VALUES(pay_method), bank_id = VALUES(bank_id)`,
        [row.id, m, net, method, bank?.id ?? null],
        conn,
      );
      for (const a of allowances) {
        await execute(
          `INSERT INTO payroll_allowances (staff_id, payroll_month, allowance_id, amount) VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE amount = VALUES(amount)`,
          [row.id, m, a.allowanceId, a.amount],
          conn,
        );
      }
      if (bank && net > 0) {
        const [rec] = await query<{ id: number }>('SELECT id FROM payroll_records WHERE staff_id = ? AND payroll_month = ?', [row.id, m], conn);
        await execute(`INSERT IGNORE INTO bank_withdrawal_categories (name, kind) VALUES ('Salaries', 'expense')`, [], conn);
        await execute(
          `INSERT INTO bank_transactions (bank_id, txn_date, txn_type, amount, description, category, payroll_record_id)
           VALUES (?, CURDATE(), 'Withdrawal', ?, ?, 'Salaries', ?)`,
          [bank.id, net, `${row.name} — salary for ${monthLabel(m)}`, rec.id],
          conn,
        );
      }
      await logActivity(
        conn,
        'Payroll',
        `Processed ${monthLabel(m)} salary payout of ${formatLKR(net)} to ${row.name} — ${bank ? `from ${bank.name} (Bank Ledger)` : 'in cash (Cash Ledger)'}`,
      );
      return `Salary paid to ${row.name} — ${bank ? `withdrawn from ${bank.name} in the Bank Ledger` : 'cash out in the Cash Ledger'}`;
    });
  });
}

/** The month's payroll is paid → its advances are locked. */
async function assertMonthOpen(staffId: number, date: string, name: string) {
  const [p] = await query<{ isPaid: number }>('SELECT is_paid AS isPaid FROM payroll_records WHERE staff_id = ? AND payroll_month = ?', [
    staffId,
    date.slice(0, 7),
  ]);
  if (p?.isPaid) throw new UserError(`${name}'s salary for ${monthLabel(date.slice(0, 7))} is already paid — advances for that month are locked.`);
}

/** Record a salary advance on a date; it is deducted in that month's payroll. */
export async function addSalaryAdvance(staffId: number, date: string, amount: number | string, note?: string) {
  return runAction(async () => {
    await requirePermission('payroll', 'add');
    const s = await getStaffMember(staffId);
    const day = dateStr(date, 'Advance date');
    const amt = num(amount, 'Advance amount', { min: 1 });
    await assertMonthOpen(s.id, day, s.name);
    await execute('INSERT INTO salary_advances (staff_id, adv_date, amount, note) VALUES (?, ?, ?, ?)', [
      s.id,
      day,
      amt,
      text(note, 'Note', { max: 255 }) || null,
    ]);
    await logActivity(undefined, 'Payroll', `Recorded salary advance of ${formatLKR(amt)} to ${s.name} on ${day}`);
    return `Advance of ${formatLKR(amt)} recorded for ${s.name}`;
  });
}

export async function deleteSalaryAdvance(advanceId: number) {
  return runAction(async () => {
    await requirePermission('payroll', 'delete');
    const aid = id(advanceId, 'Advance');
    const [a] = await query<{ staffId: number; name: string; date: string; amount: number }>(
      `SELECT sa.staff_id AS staffId, s.full_name AS name, sa.adv_date AS date, sa.amount
       FROM salary_advances sa JOIN staff s ON s.id = sa.staff_id WHERE sa.id = ?`,
      [aid],
    );
    if (!a) throw new UserError('Advance not found.');
    await assertMonthOpen(a.staffId, a.date, a.name);
    await execute('DELETE FROM salary_advances WHERE id = ?', [aid]);
    await logActivity(undefined, 'Payroll', `Deleted salary advance of ${formatLKR(a.amount)} to ${a.name} on ${a.date}`);
    return 'Advance deleted';
  });
}
