'use server';

import { getSessionUser, requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, monthStr, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR, monthLabel } from '@/lib/format';
import { removeAllowancePayment, resolveAllowances } from '@/lib/allowances';
import { BASIC_PAY_SQL } from '@/lib/payroll';
import { hasPerm } from '@/lib/permissions';
import type { AllowanceCalc, AllowanceDueEmployee, SalaryPayMethod } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

/**
 * Staff & Payroll → Allowances: allowance types and their default rates, which employees get each one (Payroll Edit),
 * and allowances paid out on their own — Cash → Cash Ledger, Bank → Bank Ledger, both under the "Allowances" category.
 */

export interface AllowanceTypeInput {
  name: string;
  calc: AllowanceCalc;
  /** Rs. per month (amount), % of basic salary (pct) or Rs. per working day (daily); ignored for manual (no rate). */
  defaultRate: number | string;
}

function clean(input: AllowanceTypeInput) {
  const calc = oneOf(input.calc, ['amount', 'pct', 'daily', 'manual'] as const, 'allowance type');
  return {
    name: text(input.name, 'Allowance name', { required: true, max: 60 }),
    calc,
    defaultRate:
      calc === 'manual'
        ? 0
        : Math.round(num(input.defaultRate || 0, calc === 'pct' ? 'Default rate (%)' : 'Default amount', { min: 0, max: calc === 'pct' ? 100 : undefined }) * 100) /
      100,
  };
}

const rateLabel = (calc: AllowanceCalc, rate: number) =>
  calc === 'manual' ? 'manual / discretionary — amount entered when paid' : calc === 'pct' ? `${rate}% of basic` : calc === 'daily' ? `${formatLKR(rate)} / working day` : `${formatLKR(rate)} / month`;

async function assertUnique(name: string, exceptId = 0) {
  const [dup] = await query('SELECT 1 FROM allowance_types WHERE name = ? AND id <> ?', [name, exceptId]);
  if (dup) throw new UserError(`"${name}" is already in the list.`);
}

async function getType(typeId: number) {
  const [t] = await query<{ id: number; name: string }>('SELECT id, name FROM allowance_types WHERE id = ?', [id(typeId, 'Allowance')]);
  if (!t) throw new UserError('Allowance not found.');
  return t;
}

export async function addAllowanceType(input: AllowanceTypeInput) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const a = clean(input);
    await assertUnique(a.name);
    await execute('INSERT INTO allowance_types (name, calc, default_rate) VALUES (?, ?, ?)', [a.name, a.calc, a.defaultRate]);
    await logActivity(undefined, 'Payroll', `Added allowance "${a.name}" (${rateLabel(a.calc, a.defaultRate)})`);
    return `"${a.name}" added — now assign it to employees`;
  });
}

/** Changing the default rate changes unpaid payslips only; paid payslips keep what was paid. */
export async function updateAllowanceType(typeId: number, input: AllowanceTypeInput) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('allowances.updateAllowanceType', [typeId, input]);
    if (held) return held;
    const t = await getType(typeId);
    const a = clean(input);
    await assertUnique(a.name, t.id);
    await execute('UPDATE allowance_types SET name = ?, calc = ?, default_rate = ? WHERE id = ?', [a.name, a.calc, a.defaultRate, t.id]);
    await logActivity(undefined, 'Payroll', `Updated allowance "${t.name}" → "${a.name}" (${rateLabel(a.calc, a.defaultRate)})`);
    return `"${a.name}" saved`;
  });
}

/** Stop / resume adding an allowance to unpaid payslips of the employees it is assigned to (paid payslips keep it). */
export async function setAllowanceActive(typeId: number, active: boolean) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('allowances.setAllowanceActive', [typeId, active]);
    if (held) return held;
    const t = await getType(typeId);
    await execute('UPDATE allowance_types SET is_active = ? WHERE id = ?', [active ? 1 : 0, t.id]);
    await logActivity(undefined, 'Payroll', `${active ? 'Resumed' : 'Stopped'} allowance "${t.name}"`);
    return `"${t.name}" ${active ? 'is back on unpaid payslips' : 'stopped — no longer added to unpaid payslips'}`;
  });
}

/** Only an allowance no payslip has used can be deleted — otherwise stop it instead. */
export async function deleteAllowanceType(typeId: number) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('allowances.deleteAllowanceType', [typeId]);
    if (held) return held;
    const t = await getType(typeId);
    const [used] = await query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM payroll_allowances pa JOIN payroll_records p ON p.staff_id = pa.staff_id AND p.payroll_month = pa.payroll_month
       WHERE pa.allowance_id = ? AND p.is_paid = 1`,
      [t.id],
    );
    if (Number(used?.n)) throw new UserError(`"${t.name}" is on ${used.n} paid payslip${Number(used.n) === 1 ? '' : 's'} — stop it instead of deleting.`);
    const [paid] = await query<{ n: number }>('SELECT COUNT(*) AS n FROM allowance_payments WHERE allowance_id = ?', [t.id]);
    if (Number(paid?.n)) throw new UserError(`"${t.name}" has ${paid.n} payment${Number(paid.n) === 1 ? '' : 's'} recorded — stop it instead of deleting.`);
    await execute('DELETE FROM payroll_allowances WHERE allowance_id = ?', [t.id]);
    await execute('DELETE FROM staff_allowances WHERE allowance_id = ?', [t.id]);
    await execute('DELETE FROM allowance_types WHERE id = ?', [t.id]);
    await logActivity(undefined, 'Payroll', `Deleted allowance "${t.name}"`);
    return `"${t.name}" deleted`;
  });
}

/**
 * Which active employees get an allowance (the list replaces the current one). rate: their own rate in the type's unit
 * (Rs. / month or % of basic) — empty = the default rate. Unpaid payslips follow at once; paid payslips keep what was paid.
 */
export async function setAllowanceAssignments(typeId: number, list: { staffId: number; rate?: number | string | null }[]) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('allowances.setAllowanceAssignments', [typeId, list]);
    if (held) return held;
    const t = await getType(typeId);
    const [type] = await query<{ calc: AllowanceCalc }>('SELECT calc FROM allowance_types WHERE id = ?', [t.id]);
    const wanted = new Map<number, number | null>();
    for (const a of list ?? []) {
      const sid = id(a.staffId, 'Employee');
      const rate =
        type.calc === 'manual' || a.rate === null || a.rate === undefined || a.rate === ''
          ? null
          : Math.round(num(a.rate, `${t.name} rate`, { min: 0, max: type.calc === 'pct' ? 100 : undefined }) * 100) / 100;
      wanted.set(sid, rate);
    }
    if (wanted.size) {
      const found = await query<{ id: number }>('SELECT id FROM staff WHERE is_active = 1 AND id IN (?)', [[...wanted.keys()]]);
      if (found.length !== wanted.size) throw new UserError('An employee in the list was not found or has resigned — reload the page.');
    }
    await withTransaction(async (conn) => {
      // Only active staff are managed here; a resigned employee's old assignment is left alone.
      const current = await query<{ staffId: number }>(
        'SELECT sa.staff_id AS staffId FROM staff_allowances sa JOIN staff s ON s.id = sa.staff_id WHERE sa.allowance_id = ? AND s.is_active = 1',
        [t.id],
        conn,
      );
      for (const c of current)
        if (!wanted.has(c.staffId)) await execute('DELETE FROM staff_allowances WHERE staff_id = ? AND allowance_id = ?', [c.staffId, t.id], conn);
      for (const [sid, rate] of wanted)
        await execute(
          'INSERT INTO staff_allowances (staff_id, allowance_id, rate) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE rate = VALUES(rate)',
          [sid, t.id, rate],
          conn,
        );
      await logActivity(conn, 'Payroll', `Assigned allowance "${t.name}" to ${wanted.size} employee${wanted.size === 1 ? '' : 's'}`);
    });
    return wanted.size ? `"${t.name}" assigned to ${wanted.size} employee${wanted.size === 1 ? '' : 's'}` : `"${t.name}" is not assigned to anyone now`;
  });
}

/**
 * For the Cash / Bank Ledger "pay a staff allowance" form: active employees whose salary for the month is not paid yet,
 * with each allowance still due (the same amounts as the payslip). Empty without the Payroll Add privilege.
 * customAmount: the user is an Admin, who may pay any amount — also more than is due, or before any days are worked —
 * so their list keeps every assigned allowance, even with nothing due yet.
 */
export async function listAllowanceDues(month: string): Promise<{ employees: AllowanceDueEmployee[]; customAmount: boolean }> {
  const user = await getSessionUser();
  if (!user || !hasPerm(user.permissions, 'payroll', 'add')) return { employees: [], customAmount: false };
  const customAmount = user.role === 'Admin';
  const m = monthStr(month);
  const staff = await query<{ id: number; name: string; employeeNo: string | null; baseSalary: number }>(
    `SELECT s.id, s.full_name AS name, s.employee_no AS employeeNo, ${BASIC_PAY_SQL} AS baseSalary
     FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
     WHERE s.is_active = 1 AND COALESCE(p.is_paid, 0) = 0 ORDER BY s.full_name`,
    [m, m],
  );
  const allow = await resolveAllowances(
    m,
    staff.map((s) => ({ staffId: s.id, baseSalary: Number(s.baseSalary), isPaid: false })),
  );
  const employees = staff
    .map((s) => ({
      staffId: s.id,
      name: s.name,
      employeeNo: s.employeeNo,
      allowances: (allow.get(s.id) ?? [])
        .map((a) => ({
          allowanceId: a.allowanceId,
          name: a.name,
          amount: a.amount,
          paid: a.paid,
          due: Math.max(0, Math.round((a.amount - a.paid) * 100) / 100),
          days: a.days,
          manual: a.manual,
        }))
        .filter((a) => a.due > 0 || customAmount || a.manual),
    }))
    .filter((s) => s.allowances.length > 0);
  return { employees, customAmount };
}

export interface AllowancePaymentInput {
  staffId: number;
  allowanceId: number;
  /** Payroll month it belongs to (YYYY-MM) — deducted from that month's salary. */
  month: string;
  date: string;
  amount: number | string;
  method: SalaryPayMethod;
  bankId?: number | null;
  note?: string;
}

/**
 * Pay an allowance on its own (before the salary). Cash → a Cash Ledger line, Bank → a Bank Ledger withdrawal — both under
 * the "Allowances" category. It is deducted from that month's salary so it is not paid twice.
 * Up to what is still due — except for an Admin, who may enter any amount (a custom amount above the accrued / default
 * rate raises that allowance on the payslip to what was paid, so the net pay stays right).
 */
export async function recordAllowancePayment(input: AllowancePaymentInput) {
  return runAction(async () => {
    const user = await requirePermission('payroll', 'add');
    const customAmount = user.role === 'Admin';
    const m = monthStr(input.month);
    const date = dateStr(input.date, 'Payment date');
    const method = oneOf(input.method, ['Cash', 'Bank'] as const, 'payment method');
    const amount = Math.round(num(input.amount, 'Amount', { min: 0.01 }) * 100) / 100;
    const note = text(input.note ?? '', 'Note', { max: 150 }) || null;
    const allowanceId = id(input.allowanceId, 'Allowance');
    return withTransaction(async (conn) => {
      const [s] = await query<{ id: number; name: string; baseSalary: number; isPaid: number | null }>(
        `SELECT s.id, s.full_name AS name, ${BASIC_PAY_SQL} AS baseSalary, p.is_paid AS isPaid
         FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
         WHERE s.id = ? AND s.is_active = 1 FOR UPDATE`,
        [m, m, id(input.staffId, 'Employee')],
        conn,
      );
      if (!s) throw new UserError('Employee not found.');
      if (s.isPaid) throw new UserError(`${s.name}'s salary for ${monthLabel(m)} is already paid — pay allowances for that month with the salary.`);
      const list = (await resolveAllowances(m, [{ staffId: s.id, baseSalary: Number(s.baseSalary), isPaid: false }], conn)).get(s.id) ?? [];
      const a = list.find((x) => x.allowanceId === allowanceId);
      if (!a) throw new UserError(`That allowance is not assigned to ${s.name} (or is stopped).`);
      const due = Math.round((a.amount - a.paid) * 100) / 100;
      // Manual / Discretionary: any amount — nothing is due in advance; what is paid becomes its amount on the payslip.
      if (!customAmount && !a.manual) {
        if (due <= 0) throw new UserError(`${s.name}'s ${a.name} allowance for ${monthLabel(m)} is already paid in full.`);
        if (amount > due) throw new UserError(`Only ${formatLKR(due)} of ${s.name}'s ${a.name} allowance for ${monthLabel(m)} is still due.`);
      }

      const description = `${a.name} allowance — ${s.name} (${monthLabel(m)})${note ? ` — ${note}` : ''}`;
      let expenseId: number | null = null;
      let bankTxnId: number | null = null;
      let bankId: number | null = null;
      let bankName = '';
      if (method === 'Bank') {
        const [b] = await query<{ id: number; name: string; balance: number }>(
          `SELECT b.id, b.name, b.opening_balance + COALESCE((SELECT SUM(CASE WHEN t.txn_type = 'Withdrawal' THEN -t.amount ELSE t.amount END)
                   FROM bank_transactions t WHERE t.bank_id = b.id), 0) AS balance
           FROM banks b WHERE b.id = ? AND b.is_active = 1`,
          [id(input.bankId, 'Bank')],
          conn,
        );
        if (!b) throw new UserError('Pick the bank the allowance is paid from.');
        await execute(`INSERT IGNORE INTO bank_withdrawal_categories (name, kind) VALUES ('Allowances', 'expense')`, [], conn);
        const r = await execute(
          `INSERT INTO bank_transactions (bank_id, txn_date, txn_type, amount, description, category) VALUES (?, ?, 'Withdrawal', ?, ?, 'Allowances')`,
          [b.id, date, amount, description],
          conn,
        );
        bankTxnId = r.insertId;
        bankId = b.id;
        bankName = b.name;
      } else {
        await execute(`INSERT IGNORE INTO cash_categories (name, flow, is_expense, can_be_due) VALUES ('Allowances', 'out', 1, 0)`, [], conn);
        const r = await execute(
          `INSERT INTO expenses (exp_date, category, description, amount, pay_type, status, paid_date) VALUES (?, 'Allowances', ?, ?, 'Cash', 'Done', ?)`,
          [date, description, amount, date],
          conn,
        );
        expenseId = r.insertId;
      }
      await execute(
        `INSERT INTO allowance_payments (staff_id, allowance_id, pay_month, pay_date, amount, method, bank_id, expense_id, bank_txn_id, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.id, a.allowanceId, m, date, amount, method, bankId, expenseId, bankTxnId, note],
        conn,
      );
      await logActivity(
        conn,
        'Payroll',
        `Paid ${a.name} allowance of ${formatLKR(amount)} to ${s.name} for ${monthLabel(m)} — ${bankName ? `from ${bankName} (Bank Ledger)` : 'in cash (Cash Ledger)'}`,
      );
      return `${a.name} allowance of ${formatLKR(amount)} paid to ${s.name} — ${bankName ? `withdrawn from ${bankName} in the Bank Ledger` : 'cash out in the Cash Ledger'} (Allowances)`;
    });
  });
}

/** Delete an allowance payment and its Cash / Bank Ledger entry (not once that month's salary is paid). */
export async function deleteAllowancePayment(paymentId: number) {
  return runAction(async () => {
    await requirePermission('payroll', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('allowances.deleteAllowancePayment', [paymentId]);
    if (held) return held;
    const pid = id(paymentId, 'Allowance payment');
    const r = await withTransaction((conn) => removeAllowancePayment(conn, pid));
    return `${r.allowance} allowance payment of ${formatLKR(r.amount)} to ${r.name} deleted — removed from the ${r.method === 'Bank' ? 'Bank' : 'Cash'} Ledger`;
  });
}
