export interface SalaryInput {
  baseSalary: number;
  overtimeHours: number;
  overtimeRate: number;
  commissionBonus: number;
  /** Labour charges credited to this staff member on invoices issued in the month. */
  laborEarnings?: number;
  /** Allowances for the month (Staff & Payroll → Allowances). */
  allowanceTotal?: number;
  /** Allowances already paid out separately this month — deducted, so they are not paid twice. */
  allowancesPaid?: number;
  advances: number;
  /** Deductions for the month (fines, damage, loan recovery …) — taken off the net pay; no money is paid out for them. */
  deductions?: number;
}

/**
 * What an allowance type gives a staff member for a month: its Rs. amount, its % of their basic salary,
 * or (daily) its Rs. per working day × the days they worked — so it accrues only for days worked.
 */
export function allowanceDefault(calc: 'amount' | 'pct' | 'daily', rate: number, baseSalary: number, daysWorked = 0): number {
  const r = Number(rate) || 0;
  if (calc === 'pct') return Math.round((Number(baseSalary) || 0) * r) / 100;
  if (calc === 'daily') return Math.round(r * Math.max(0, Number(daysWorked) || 0) * 100) / 100;
  return r;
}

export function calcNetSalary(s: SalaryInput) {
  const otPay = (Number(s.overtimeHours) || 0) * (Number(s.overtimeRate) || 0);
  const allowances = Number(s.allowanceTotal) || 0;
  const gross = (Number(s.baseSalary) || 0) + otPay + allowances + (Number(s.commissionBonus) || 0) + (Number(s.laborEarnings) || 0);
  const net = Math.max(0, gross - (Number(s.advances) || 0) - (Number(s.allowancesPaid) || 0) - (Number(s.deductions) || 0));
  return { otPay, allowances, gross, net };
}

/**
 * SQL: labour charges credited to staff `s` in a month (YYYY-MM — takes TWO ? parameters, both the month).
 *  - labour on invoices, counted in the invoice's month;
 *  - labour on job cards not invoiced yet, counted in the month the job card was opened.
 * A labour line belongs to its chosen mechanic, or (older lines with none) to the job card's assigned mechanic.
 * Each line counts its own amount after its line discount (a bill-level discount doesn't reduce it).
 */
/** Parts incentive: % of the net income (revenue − cost, never below 0) or a fixed amount. */
export function calcPartsIncentive(r: { revenue: number; cost: number; mode: 'pct' | 'amount' | null; value: number }): number {
  if (!r.mode) return 0;
  if (r.mode === 'amount') return r.value;
  return Math.round(Math.max(0, r.revenue - r.cost) * r.value) / 100;
}

export const LABOR_EARNINGS_SQL = `(COALESCE((
  SELECT SUM(GREATEST(ii.quantity * ii.unit_price - ii.discount, 0))
  FROM invoice_items ii
  JOIN invoices i ON i.id = ii.invoice_id
  LEFT JOIN job_cards j ON j.id = i.job_card_id
  WHERE ii.item_type = 'labor' AND COALESCE(ii.staff_id, j.mechanic_id) = s.id
    AND DATE_FORMAT(i.invoice_date, '%Y-%m') = ?
), 0) + COALESCE((
  SELECT SUM(GREATEST(ji.quantity * ji.unit_price - ji.discount, 0))
  FROM job_card_items ji
  JOIN job_cards j ON j.id = ji.job_card_id
  LEFT JOIN invoices i ON i.job_card_id = j.id
  WHERE i.id IS NULL AND ji.item_type = 'labor' AND COALESCE(ji.staff_id, j.mechanic_id) = s.id
    AND DATE_FORMAT(j.created_at, '%Y-%m') = ?
), 0))`;

/**
 * SQL: salary advances deducted for staff `s` in a month (one ? parameter, the month YYYY-MM):
 * the amount typed on the payslip earlier (payroll_records p) + every dated advance in that month.
 */
/** SQL: deductions for staff `s` in a month (one ? parameter, the month YYYY-MM). */
export const DEDUCTIONS_SQL = `COALESCE((
  SELECT SUM(sd.amount) FROM salary_deductions sd
  WHERE sd.staff_id = s.id AND DATE_FORMAT(sd.ded_date, '%Y-%m') = ?
), 0)`;

export const ADVANCES_SQL = `(COALESCE(p.advances_deducted, 0) + COALESCE((
  SELECT SUM(sa.amount) FROM salary_advances sa
  WHERE sa.staff_id = s.id AND DATE_FORMAT(sa.adv_date, '%Y-%m') = ?
), 0))`;
