// Payroll allowances (Staff & Payroll → Payroll Settings). Server-side only.
import { query } from '@/lib/db';
import { allowanceDefault } from '@/lib/payroll';
import type { AllowanceCalc, PayrollAllowance } from '@/lib/types';

type Conn = Parameters<typeof query>[2];
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Each staff member's allowances for a month.
 *  - Not paid yet: every active allowance type — the amount changed on the payslip, else the type's default rate.
 *  - Paid: exactly the amounts stored when the salary was paid (later changes to the defaults don't alter a paid payslip).
 */
export async function resolveAllowances(
  month: string,
  staff: { staffId: number; baseSalary: number; isPaid: boolean }[],
  conn?: Conn,
): Promise<Map<number, PayrollAllowance[]>> {
  const out = new Map<number, PayrollAllowance[]>();
  if (!staff.length) return out;
  const [types, stored] = await Promise.all([
    query<{ id: number; name: string; calc: AllowanceCalc; rate: number; active: number }>(
      'SELECT id, name, calc, default_rate AS rate, is_active AS active FROM allowance_types ORDER BY name',
      [],
      conn,
    ),
    query<{ staffId: number; allowanceId: number; amount: number }>(
      'SELECT staff_id AS staffId, allowance_id AS allowanceId, amount FROM payroll_allowances WHERE payroll_month = ? AND staff_id IN (?)',
      [month, staff.map((s) => s.staffId)],
      conn,
    ),
  ]);
  for (const s of staff) {
    const mine = new Map(stored.filter((r) => r.staffId === s.staffId).map((r) => [r.allowanceId, Number(r.amount)]));
    const list: PayrollAllowance[] = [];
    for (const t of types) {
      const def = round2(allowanceDefault(t.calc, Number(t.rate), s.baseSalary));
      if (s.isPaid) {
        if (mine.has(t.id)) list.push({ allowanceId: t.id, name: t.name, amount: mine.get(t.id)!, defaultAmount: def });
      } else if (t.active) {
        list.push({ allowanceId: t.id, name: t.name, amount: mine.get(t.id) ?? def, defaultAmount: def });
      }
    }
    out.set(s.staffId, list);
  }
  return out;
}

export const allowanceTotal = (list: PayrollAllowance[]) => round2(list.reduce((sum, a) => sum + a.amount, 0));
