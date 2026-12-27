'use server';

import { getSessionUser, requirePermission } from '@/lib/session';
import { hasPerm } from '@/lib/permissions';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, monthStr, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR, monthLabel } from '@/lib/format';
import { ADVANCES_SQL, BASIC_PAY_SQL, DEDUCTIONS_SQL, LABOR_EARNINGS_SQL, PAY_BASES, calcNetSalary, type PayBasis } from '@/lib/payroll';
import { allowanceTotal, allowancesPaidTotal, resolveAllowances } from '@/lib/allowances';
import { assertAdvanceMonthOpen, removeSalaryAdvance } from '@/lib/salary-advances';
import type { AdvanceStaffOption, SalaryPayMethod } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

/**
 * Employees for the Cash / Bank Ledger "Salary Advance" form, for a payroll month: whether that salary is paid (locked) and the advances
 * given so far. Empty without the Payroll Add privilege.
 */
export async function listAdvanceStaff(month: string): Promise<AdvanceStaffOption[]> {
  const user = await getSessionUser();
  if (!user || !hasPerm(user.permissions, 'payroll', 'add')) return [];
  const m = monthStr(month);
  const rows = await query<{ id: number; name: string; employeeNo: string | null; salaryPaid: number; advanced: number }>(
    `SELECT s.id, s.full_name AS name, s.employee_no AS employeeNo, COALESCE(p.is_paid, 0) AS salaryPaid,
            ${ADVANCES_SQL} AS advanced
     FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
     WHERE s.is_active = 1 ORDER BY s.full_name`,
    [m, m],
  );
  return rows.map((r) => ({ ...r, salaryPaid: Boolean(Number(r.salaryPaid)), advanced: Number(r.advanced) }));
}

export interface StaffInput {
  employeeNo?: string;
  name: string;
  role: string;
  phone?: string;
  /** Rs per month, or Rs per day when payBasis is Daily. */
  baseSalary: number | string;
  payBasis?: PayBasis;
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
    const basis = oneOf(input.payBasis ?? 'Monthly', PAY_BASES, 'pay basis');
    const res = await execute(
      'INSERT INTO staff (employee_no, full_name, role, phone, base_salary, pay_basis, overtime_rate, labor_share_pct) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        employeeNo,
        name,
        role,
        text(input.phone, 'Phone', { max: 20 }) || null,
        num(input.baseSalary, basis === 'Daily' ? 'Daily salary' : 'Monthly salary', { min: 0 }),
        basis,
        num(input.overtimeRate || 0, 'Overtime rate', { min: 0 }),
        cleanPct(input.laborPct),
      ],
    );
    await reserveEmployeeNo(employeeNo, res.insertId);
    await logActivity(undefined, 'Payroll', `Added new staff member ${name} (${role}, ${basis === 'Daily' ? 'daily' : 'monthly'} salary)`);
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
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('payroll.markStaffResigned', [staffId]);
    if (held) return held;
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
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('payroll.setStaffEmployeeNo', [staffId, employeeNo]);
    if (held) return held;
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
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('payroll.setStaffLaborPct', [staffId, pct]);
    if (held) return held;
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
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('payroll.savePayroll', [staffId, month, input]);
    if (held) return held;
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
        Math.round(num(input.workingDays || 0, 'Working days', { min: 0, max: 31 }) * 2) / 2, // whole or half days
        num(input.overtimeHours || 0, 'Overtime hours', { min: 0, max: 744 }),
        num(input.commissionBonus || 0, 'Commission / bonus', { min: 0 }),
        0, // new record: no earlier typed advance; dated advances are added separately
      ],
    );
    // Allowances: store only amounts changed from the default (so a default change still follows on this payslip).
    if (input.allowances?.length) {
      const [st] = await query<{ base: number }>(
        `SELECT ${BASIC_PAY_SQL} AS base FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ? WHERE s.id = ?`,
        [m, m, s.id],
      );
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
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('payroll.markSalaryPaid', [staffId, month, payment]);
    if (held) return held;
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
        deductions: number | null;
        laborEarnings: number;
        isPaid: number | null;
      }>(
        `SELECT s.id, s.full_name AS name, ${BASIC_PAY_SQL} AS baseSalary, s.overtime_rate AS overtimeRate,
                p.overtime_hours AS overtimeHours, p.commission_bonus AS commissionBonus,
                ${ADVANCES_SQL} AS advances, ${DEDUCTIONS_SQL} AS deductions, p.is_paid AS isPaid,
                ${LABOR_EARNINGS_SQL} AS laborEarnings
         FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
         WHERE s.id = ? FOR UPDATE`,
        [m, m, m, m, m, m, id(staffId, 'Staff member')],
        conn,
      );
      if (!row) throw new UserError('Staff member not found.');
      if (row.isPaid) throw new UserError(`${row.name} has already been paid for ${monthLabel(m)}.`);

      // This month's allowances, stored with the payslip as paid.
      const allowances = (await resolveAllowances(m, [{ staffId: row.id, baseSalary: Number(row.baseSalary), isPaid: false }], conn)).get(row.id) ?? [];
      const { net } = calcNetSalary({
        allowanceTotal: allowanceTotal(allowances),
        allowancesPaid: allowancesPaidTotal(allowances),
        baseSalary: Number(row.baseSalary),
        overtimeRate: row.overtimeRate,
        overtimeHours: row.overtimeHours ?? 0,
        commissionBonus: row.commissionBonus ?? 0,
        laborEarnings: Number(row.laborEarnings) || 0,
        advances: Number(row.advances) || 0,
        deductions: Number(row.deductions) || 0,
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

/**
 * Record a salary advance on a date; it is deducted in that month's payroll. Paid from:
 *  - Cash → shown in the Cash Ledger as a Salary Advance (cash in hand goes down);
 *  - Bank → a Bank Ledger withdrawal from that bank (category "Salary Advance"), linked to the advance — deleting either
 *    removes both. Cash in hand is not changed. The bank may go negative (overdrawn).
 */
export async function addSalaryAdvance(staffId: number, date: string, amount: number | string, note?: string, payment: SalaryPayment = { method: 'Cash' }) {
  return runAction(async () => {
    await requirePermission('payroll', 'add');
    const s = await getStaffMember(staffId);
    const day = dateStr(date, 'Advance date');
    const amt = Math.round(num(amount, 'Advance amount', { min: 1 }) * 100) / 100;
    const memo = text(note, 'Note', { max: 255 }) || null;
    const method = oneOf(payment?.method ?? 'Cash', ['Cash', 'Bank'] as const, 'payment source');
    return withTransaction(async (conn) => {
      await assertAdvanceMonthOpen(s.id, day, s.name, conn);
      let bank: { id: number; name: string } | null = null;
      if (method === 'Bank') {
        const [b] = await query<{ id: number; name: string }>('SELECT id, name FROM banks WHERE id = ? AND is_active = 1', [payment.bankId ? id(payment.bankId, 'Bank') : 0], conn);
        if (!b) throw new UserError('Pick the bank the advance is paid from.');
        bank = b;
      }
      const r = await execute('INSERT INTO salary_advances (staff_id, adv_date, amount, note, pay_method) VALUES (?, ?, ?, ?, ?)', [s.id, day, amt, memo, method], conn);
      if (bank) {
        await execute(`INSERT IGNORE INTO bank_withdrawal_categories (name, kind) VALUES ('Salary Advance', 'expense')`, [], conn);
        await execute(
          `INSERT INTO bank_transactions (bank_id, txn_date, txn_type, amount, description, category, salary_advance_id)
           VALUES (?, ?, 'Withdrawal', ?, ?, 'Salary Advance', ?)`,
          [bank.id, day, amt, `${s.name} — salary advance${memo ? ` — ${memo}` : ''}`.slice(0, 200), r.insertId],
          conn,
        );
      }
      await logActivity(
        conn,
        'Payroll',
        `Recorded salary advance of ${formatLKR(amt)} to ${s.name} on ${day} — ${bank ? `from ${bank.name} (Bank Ledger)` : 'in cash (Cash Ledger)'}`,
      );
      return `Advance of ${formatLKR(amt)} recorded for ${s.name} — ${bank ? `withdrawn from ${bank.name} in the Bank Ledger` : 'cash out in the Cash Ledger'}`;
    });
  });
}

/**
 * Record a deduction from a staff member's pay on a date (fine, damage, loan recovery …): taken off that month's net pay.
 * No money is paid out, so neither ledger changes. Locked once that month's salary is paid.
 */
export async function addSalaryDeduction(staffId: number, date: string, amount: number | string, reason: string) {
  return runAction(async () => {
    await requirePermission('payroll', 'add');
    const s = await getStaffMember(staffId);
    const day = dateStr(date, 'Deduction date');
    const amt = Math.round(num(amount, 'Deduction amount', { min: 1 }) * 100) / 100;
    const why = text(reason, 'Reason', { required: true, max: 150 });
    return withTransaction(async (conn) => {
      await assertAdvanceMonthOpen(s.id, day, s.name, conn);
      await execute('INSERT INTO salary_deductions (staff_id, ded_date, amount, reason) VALUES (?, ?, ?, ?)', [s.id, day, amt, why], conn);
      await logActivity(conn, 'Payroll', `Recorded deduction of ${formatLKR(amt)} from ${s.name}'s pay on ${day} (${why})`);
      return `Deduction of ${formatLKR(amt)} recorded for ${s.name} — taken off the ${monthLabel(day.slice(0, 7))} salary`;
    });
  });
}

/** Delete a deduction — not once that month's salary is paid. */
export async function deleteSalaryDeduction(deductionId: number) {
  return runAction(async () => {
    await requirePermission('payroll', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('payroll.deleteSalaryDeduction', [deductionId]);
    if (held) return held;
    const did = id(deductionId, 'Deduction');
    return withTransaction(async (conn) => {
      const [d] = await query<{ staffId: number; name: string; date: string; amount: number; reason: string }>(
        `SELECT sd.staff_id AS staffId, s.full_name AS name, sd.ded_date AS date, sd.amount, sd.reason
         FROM salary_deductions sd JOIN staff s ON s.id = sd.staff_id WHERE sd.id = ? FOR UPDATE`,
        [did],
        conn,
      );
      if (!d) throw new UserError('Deduction not found.');
      await assertAdvanceMonthOpen(d.staffId, d.date, d.name, conn);
      await execute('DELETE FROM salary_deductions WHERE id = ?', [did], conn);
      await logActivity(conn, 'Payroll', `Deleted deduction of ${formatLKR(Number(d.amount))} from ${d.name}'s pay on ${d.date} (${d.reason})`);
      return 'Deduction deleted';
    });
  });
}

/** Delete an advance (and its Bank Ledger withdrawal, if paid from a bank) — not once that month's salary is paid. */
export async function deleteSalaryAdvance(advanceId: number) {
  return runAction(async () => {
    await requirePermission('payroll', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('payroll.deleteSalaryAdvance', [advanceId]);
    if (held) return held;
    const aid = id(advanceId, 'Advance');
    const r = await withTransaction((conn) => removeSalaryAdvance(conn, aid));
    return r.bank ? `Advance deleted — taken off ${r.bank} in the Bank Ledger` : 'Advance deleted';
  });
}
