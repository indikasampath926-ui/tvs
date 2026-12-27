'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, id, monthStr, num, oneOf, runAction } from '@/lib/action-utils';
import { getInvoices } from '@/lib/data';
import { formatLKR, monthLabel } from '@/lib/format';
import type { IncentiveMode, Invoice } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

/** Set a staff member's parts incentive for a month: a % of the net income on their parts sales, or a fixed amount (Rs.). Empty value clears it. */
export async function savePartsIncentive(staffId: number, month: string, mode: IncentiveMode, value: number | string | null) {
  return runAction(async () => {
    await requirePermission('parts_incentive', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('parts-incentive.savePartsIncentive', [staffId, month, mode, value]);
    if (held) return held;
    const [s] = await query<{ id: number; name: string }>('SELECT id, full_name AS name FROM staff WHERE id = ?', [id(staffId, 'Staff member')]);
    if (!s) throw new UserError('Staff member not found.');
    const m = monthStr(month);
    const kind = oneOf(mode, ['pct', 'amount'] as const, 'incentive type');
    if (value === null || value === '') {
      await execute('DELETE FROM parts_incentives WHERE staff_id = ? AND incentive_month = ?', [s.id, m]);
      return `Parts incentive cleared for ${s.name} (${monthLabel(m)})`;
    }
    const v = Math.round(num(value, kind === 'pct' ? 'Incentive %' : 'Incentive amount', { min: 0, max: kind === 'pct' ? 100 : 10_000_000 }) * 100) / 100;
    await execute(
      `INSERT INTO parts_incentives (staff_id, incentive_month, mode, value) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE mode = VALUES(mode), value = VALUES(value)`,
      [s.id, m, kind, v],
    );
    const label = kind === 'pct' ? `${v}% of parts net income` : formatLKR(v);
    await logActivity(undefined, 'Payroll', `Parts incentive for ${s.name} (${monthLabel(m)}): ${label}`);
    return `${s.name}: parts incentive set to ${label}`;
  });
}

/** Set a mechanic's labour incentive for a month: a % of their labour charges, or a fixed amount (Rs.). Empty value clears it. */
export async function saveLabourIncentive(staffId: number, month: string, mode: IncentiveMode, value: number | string | null) {
  return runAction(async () => {
    await requirePermission('parts_incentive', 'edit');
    const held = await holdForApproval('parts-incentive.saveLabourIncentive', [staffId, month, mode, value]);
    if (held) return held;
    const [s] = await query<{ id: number; name: string }>('SELECT id, full_name AS name FROM staff WHERE id = ?', [id(staffId, 'Staff member')]);
    if (!s) throw new UserError('Staff member not found.');
    const m = monthStr(month);
    const kind = oneOf(mode, ['pct', 'amount'] as const, 'incentive type');
    // It replaces Labour Earned on the payslip, so a paid (locked) payslip can't change.
    const [paid] = await query<{ isPaid: number }>('SELECT is_paid AS isPaid FROM payroll_records WHERE staff_id = ? AND payroll_month = ?', [s.id, m]);
    if (paid?.isPaid) throw new UserError(`${s.name}'s salary for ${monthLabel(m)} is already paid — its Labour Earned is locked.`);
    if (value === null || value === '') {
      await execute('DELETE FROM labour_incentives WHERE staff_id = ? AND incentive_month = ?', [s.id, m]);
      return `Labour incentive cleared for ${s.name} (${monthLabel(m)})`;
    }
    const v = Math.round(num(value, kind === 'pct' ? 'Incentive %' : 'Incentive amount', { min: 0, max: kind === 'pct' ? 100 : 10_000_000 }) * 100) / 100;
    await execute(
      `INSERT INTO labour_incentives (staff_id, incentive_month, mode, value) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE mode = VALUES(mode), value = VALUES(value)`,
      [s.id, m, kind, v],
    );
    const label = kind === 'pct' ? `${v}% of labour charges` : formatLKR(v);
    await logActivity(undefined, 'Payroll', `Labour incentive for ${s.name} (${monthLabel(m)}): ${label}`);
    return `${s.name}: labour incentive set to ${label}`;
  });
}

/**
 * Parts Details popup: move a sold part line to another employee (by Employee No.), or remove the employee from it (empty number).
 * The job card's matching line is updated too, so a later invoice update keeps the change.
 */
export async function setPartLineEmployee(lineId: number, employeeNo: string) {
  return runAction(async () => {
    await requirePermission('parts_incentive', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('parts-incentive.setPartLineEmployee', [lineId, employeeNo]);
    if (held) return held;
    const msg = await assignPartLine(lineId, employeeNo);
    return msg ?? 'No change';
  });
}

/** A completed job's invoice: its spare-part lines with the Employee No. on each (the only thing that can still be edited). */
export async function getJobInvoicePartLines(
  jobId: number,
): Promise<{ lineId: number; name: string; qty: number; employeeNo: string | null; staffName: string | null }[]> {
  await requirePermission('jobs', 'view');
  return query(
    `SELECT ii.id AS lineId, ii.description AS name, ii.quantity AS qty, s.employee_no AS employeeNo, s.full_name AS staffName
     FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id LEFT JOIN staff s ON s.id = ii.staff_id
     WHERE i.job_card_id = ? AND ii.item_type = 'part' ORDER BY ii.id`,
    [id(jobId, 'Job card')],
  );
}

/** Completed job: change only the Employee No. on its invoice's part lines. */
export async function saveJobPartEmployees(jobId: number, changes: { lineId: number; employeeNo: string }[]) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('parts-incentive.saveJobPartEmployees', [jobId, changes]);
    if (held) return held;
    const [inv] = await query<{ id: number; num: string }>('SELECT id, invoice_number AS num FROM invoices WHERE job_card_id = ?', [id(jobId, 'Job card')]);
    if (!inv) throw new UserError('This job card has no invoice.');
    const done: string[] = [];
    for (const c of Array.isArray(changes) ? changes : []) {
      const msg = await assignPartLine(c.lineId, c.employeeNo, inv.id);
      if (msg) done.push(msg);
    }
    return done.length ? `${inv.num}: Employee No. updated on ${done.length} part${done.length === 1 ? '' : 's'}` : 'No changes';
  });
}

/**
 * Move a sold part line to another employee (by Employee No.), or remove the employee (empty number).
 * The job card's matching line is updated too, so a later invoice update keeps the change. Returns null when nothing changed.
 */
async function assignPartLine(lineId: number, employeeNo: string, invoiceId?: number): Promise<string | null> {
  const [line] = await query<{
    id: number;
    invoiceId: number;
    partId: number | null;
    staffId: number | null;
    name: string;
    invoice: string;
    jobId: number | null;
    oldName: string | null;
  }>(
    `SELECT ii.id, ii.invoice_id AS invoiceId, ii.part_id AS partId, ii.staff_id AS staffId, ii.description AS name, i.invoice_number AS invoice,
            i.job_card_id AS jobId, s.full_name AS oldName
     FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id LEFT JOIN staff s ON s.id = ii.staff_id
     WHERE ii.id = ? AND ii.item_type = 'part'`,
    [id(lineId, 'Line')],
  );
  if (!line || (invoiceId && line.invoiceId !== invoiceId)) throw new UserError('That invoice line no longer exists.');
  const no = String(employeeNo ?? '')
    .trim()
    .toUpperCase();
  let staff: { id: number; name: string } | null = null;
  if (no) {
    [staff] = await query<{ id: number; name: string }>('SELECT id, full_name AS name FROM staff WHERE employee_no = ? AND is_active = 1', [no]);
    if (!staff) throw new UserError(`No current employee has Employee No. ${no}.`);
  }
  if ((staff?.id ?? null) === line.staffId) return null;
  await withTransaction(async (conn) => {
    await execute('UPDATE invoice_items SET staff_id = ? WHERE id = ?', [staff?.id ?? null, line.id], conn);
    if (line.jobId && line.partId)
      await execute(
        `UPDATE job_card_items SET staff_id = ? WHERE job_card_id = ? AND item_type = 'part' AND part_id = ? AND staff_id <=> ? LIMIT 1`,
        [staff?.id ?? null, line.jobId, line.partId, line.staffId],
        conn,
      );
  });
  const what = staff ? `moved to ${staff.name} (${no})` : `removed from ${line.oldName ?? 'the employee'}`;
  await logActivity(undefined, 'Payroll', `Employee No.: ${line.name} on ${line.invoice} ${what}`);
  return `${line.name} on ${line.invoice} ${what}`;
}

/** One invoice for the Parts Details popup (view / print). */
export async function getIncentiveInvoice(invoiceId: number): Promise<Invoice | null> {
  await requirePermission('parts_incentive', 'view');
  const [inv] = await getInvoices({ id: id(invoiceId, 'Invoice') });
  return inv ?? null;
}
