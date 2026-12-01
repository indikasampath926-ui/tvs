'use server';

import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, monthStr, num, runAction, text } from '@/lib/action-utils';
import { formatLKR, monthLabel } from '@/lib/format';
import { LABOR_EARNINGS_SQL, calcNetSalary } from '@/lib/payroll';

export interface StaffInput {
  name: string;
  role: string;
  phone?: string;
  baseSalary: number | string;
  overtimeRate: number | string;
}

export interface PayrollInput {
  workingDays: number | string;
  overtimeHours: number | string;
  commissionBonus: number | string;
  advances: number | string;
}

export async function addStaff(input: StaffInput) {
  return runAction(async () => {
    const name = text(input.name, 'Full name', { required: true, max: 120 });
    const role = text(input.role, 'Role', { required: true, max: 60 });
    await execute('INSERT INTO staff (full_name, role, phone, base_salary, overtime_rate) VALUES (?, ?, ?, ?, ?)', [
      name,
      role,
      text(input.phone, 'Phone', { max: 20 }) || null,
      num(input.baseSalary, 'Base salary', { min: 0 }),
      num(input.overtimeRate || 0, 'Overtime rate', { min: 0 }),
    ]);
    await logActivity(undefined, 'Payroll', `Added new staff member ${name} (${role})`);
    return `Added ${name} to staff payroll`;
  });
}

async function getStaffMember(staffId: number) {
  const [s] = await query<{ id: number; name: string }>('SELECT id, full_name AS name FROM staff WHERE id = ?', [
    id(staffId, 'Staff member'),
  ]);
  if (!s) throw new UserError('Staff member not found.');
  return s;
}

export async function savePayroll(staffId: number, month: string, input: PayrollInput) {
  return runAction(async () => {
    const s = await getStaffMember(staffId);
    const m = monthStr(month);
    const [existing] = await query<{ isPaid: number }>(
      'SELECT is_paid AS isPaid FROM payroll_records WHERE staff_id = ? AND payroll_month = ?',
      [s.id, m],
    );
    if (existing?.isPaid) throw new UserError(`${s.name}'s salary for ${monthLabel(m)} is already paid and locked.`);

    await execute(
      `INSERT INTO payroll_records (staff_id, payroll_month, working_days, overtime_hours, commission_bonus, advances_deducted)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE working_days = VALUES(working_days), overtime_hours = VALUES(overtime_hours),
         commission_bonus = VALUES(commission_bonus), advances_deducted = VALUES(advances_deducted)`,
      [
        s.id,
        m,
        num(input.workingDays || 0, 'Working days', { min: 0, max: 31, int: true }),
        num(input.overtimeHours || 0, 'Overtime hours', { min: 0, max: 744 }),
        num(input.commissionBonus || 0, 'Commission / bonus', { min: 0 }),
        num(input.advances || 0, 'Advances', { min: 0 }),
      ],
    );
    await logActivity(undefined, 'Payroll', `Updated ${monthLabel(m)} payroll figures for ${s.name}`);
    return `Payroll updated for ${s.name}`;
  });
}

export async function markSalaryPaid(staffId: number, month: string) {
  return runAction(async () => {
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
                p.advances_deducted AS advances, p.is_paid AS isPaid,
                ${LABOR_EARNINGS_SQL} AS laborEarnings
         FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
         WHERE s.id = ? FOR UPDATE`,
        [m, m, m, id(staffId, 'Staff member')],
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
        advances: row.advances ?? 0,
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
