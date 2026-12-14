'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { formatLKR } from '@/lib/format';
import type { AllowanceCalc } from '@/lib/types';

/** Staff & Payroll → Payroll Settings: allowance types and their default rates (Payroll Edit privilege). */

export interface AllowanceTypeInput {
  name: string;
  calc: AllowanceCalc;
  /** Rs. per month (amount) or % of basic salary (pct). */
  defaultRate: number | string;
}

function clean(input: AllowanceTypeInput) {
  const calc = oneOf(input.calc, ['amount', 'pct'] as const, 'allowance type');
  return {
    name: text(input.name, 'Allowance name', { required: true, max: 60 }),
    calc,
    defaultRate:
      Math.round(num(input.defaultRate || 0, calc === 'pct' ? 'Default rate (%)' : 'Default amount', { min: 0, max: calc === 'pct' ? 100 : undefined }) * 100) /
      100,
  };
}

const rateLabel = (calc: AllowanceCalc, rate: number) => (calc === 'pct' ? `${rate}% of basic` : `${formatLKR(rate)} / month`);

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
    return `"${a.name}" added — it is now on every unpaid payslip`;
  });
}

/** Changing the default rate changes unpaid payslips only; paid payslips keep what was paid. */
export async function updateAllowanceType(typeId: number, input: AllowanceTypeInput) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
    const t = await getType(typeId);
    const a = clean(input);
    await assertUnique(a.name, t.id);
    await execute('UPDATE allowance_types SET name = ?, calc = ?, default_rate = ? WHERE id = ?', [a.name, a.calc, a.defaultRate, t.id]);
    await logActivity(undefined, 'Payroll', `Updated allowance "${t.name}" → "${a.name}" (${rateLabel(a.calc, a.defaultRate)})`);
    return `"${a.name}" saved`;
  });
}

/** Stop / resume adding an allowance to unpaid payslips (paid payslips keep it). */
export async function setAllowanceActive(typeId: number, active: boolean) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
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
    const t = await getType(typeId);
    const [used] = await query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM payroll_allowances pa JOIN payroll_records p ON p.staff_id = pa.staff_id AND p.payroll_month = pa.payroll_month
       WHERE pa.allowance_id = ? AND p.is_paid = 1`,
      [t.id],
    );
    if (Number(used?.n)) throw new UserError(`"${t.name}" is on ${used.n} paid payslip${Number(used.n) === 1 ? '' : 's'} — stop it instead of deleting.`);
    await execute('DELETE FROM payroll_allowances WHERE allowance_id = ?', [t.id]);
    await execute('DELETE FROM allowance_types WHERE id = ?', [t.id]);
    await logActivity(undefined, 'Payroll', `Deleted allowance "${t.name}"`);
    return `"${t.name}" deleted`;
  });
}
