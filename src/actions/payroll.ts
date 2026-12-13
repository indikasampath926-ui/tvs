'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, monthStr, num, runAction, text } from '@/lib/action-utils';
import { formatLKR, monthLabel } from '@/lib/format';
import { ADVANCES_SQL, LABOR_EARNINGS_SQL, calcNetSalary } from '@/lib/payroll';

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
    await logActivity(undefined, 'Payroll', `Updated ${monthLabel(m)} payroll figures for ${s.name}`);
    return `Payroll updated for ${s.name}`;
  });
}

export async function markSalaryPaid(staffId: number, month: string) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const m = monthStr(month);
    return withTransaction(async (conn) => {
      const [row] = await query<{
        name: string;
        baseSalary: number;
        overtimeRate: number;
        overtimeHours: number | null;
        commissionBonus: number | null;
        advances: number | null;
        laborEarnings: number;
        isPaid: number | null;
      }>(
        `SELECT s.full_name AS name, s.base_salary AS baseSalary, s.overtime_rate AS overtimeRate,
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

      const { net } = calcNetSalary({
        baseSalary: row.baseSalary,
        overtimeRate: row.overtimeRate,
        overtimeHours: row.overtimeHours ?? 0,
        commissionBonus: row.commissionBonus ?? 0,
        laborEarnings: Number(row.laborEarnings) || 0,
        advances: Number(row.advances) || 0,
      });
      await execute(
        `INSERT INTO payroll_records (staff_id, payroll_month, net_payable, is_paid, paid_at)
         VALUES (?, ?, ?, 1, NOW())
         ON DUPLICATE KEY UPDATE net_payable = VALUES(net_payable), is_paid = 1, paid_at = NOW()`,
        [staffId, m, net],
        conn,
      );
      await logActivity(conn, 'Payroll', `Processed ${monthLabel(m)} salary payout of ${formatLKR(net)} to ${row.name}`);
      return `Salary marked as paid for ${row.name}`;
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
