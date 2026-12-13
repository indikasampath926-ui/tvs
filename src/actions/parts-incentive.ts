'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, id, monthStr, num, oneOf, runAction } from '@/lib/action-utils';
import { getInvoices } from '@/lib/data';
import { formatLKR, monthLabel } from '@/lib/format';
import type { IncentiveMode, Invoice } from '@/lib/types';

/** Set a staff member's parts incentive for a month: a % of the net income on their parts sales, or a fixed amount (Rs.). Empty value clears it. */
export async function savePartsIncentive(staffId: number, month: string, mode: IncentiveMode, value: number | string | null) {
  return runAction(async () => {
    await requirePermission('payroll', 'edit');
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

/** One invoice for the Parts Details popup (view / print). */
export async function getIncentiveInvoice(invoiceId: number): Promise<Invoice | null> {
  await requirePermission('payroll', 'view');
  const [inv] = await getInvoices({ id: id(invoiceId, 'Invoice') });
  return inv ?? null;
}
