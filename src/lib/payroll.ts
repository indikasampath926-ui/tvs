/** How a staff member's basic pay is set: a fixed monthly salary, or a daily rate × the days worked in the month. */
export type PayBasis = 'Monthly' | 'Daily';
export const PAY_BASES: PayBasis[] = ['Monthly', 'Daily'];

/**
 * SQL: working days for staff `s` in a month, with `p` = that month's payroll_records row (one ? parameter, the month):
 * typed on the payslip, else days worked in Staff Attendance (Present = 1, Half Day = ½), else 26.
 */
export const WORKING_DAYS_SQL = `COALESCE(p.working_days, (
  SELECT SUM(a.status = 'Present') + SUM(a.status = 'Half Day') / 2
  FROM staff_attendance a WHERE a.staff_id = s.id AND DATE_FORMAT(a.att_date, '%Y-%m') = ?
  HAVING COUNT(*) > 0
), 26)`;

/** SQL: the month's basic pay for staff `s` (one ? parameter, the month) — the monthly salary, or daily rate × working days. */
export const BASIC_PAY_SQL = `IF(s.pay_basis = 'Daily', ROUND(s.base_salary * ${WORKING_DAYS_SQL}, 2), s.base_salary)`;

/** The month's basic pay (same as BASIC_PAY_SQL). */
export function basicPay(basis: PayBasis, rate: number, workingDays: number): number {
  const r = Number(rate) || 0;
  return basis === 'Daily' ? Math.round(r * Math.max(0, Number(workingDays) || 0) * 100) / 100 : r;
}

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
 * or (daily) its Rs. per working day × the days they worked — so it accrues only for days worked. A manual type gives nothing until it is paid.
 */
export function allowanceDefault(calc: 'amount' | 'pct' | 'daily' | 'manual', rate: number, baseSalary: number, daysWorked = 0): number {
  if (calc === 'manual') return 0;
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
/** Labour incentive: % of the labour charges or a fixed amount. */
export function calcLabourIncentive(r: { charges: number; mode: 'pct' | 'amount' | null; value: number }): number {
  if (!r.mode) return 0;
  if (r.mode === 'amount') return r.value;
  return Math.round(Math.max(0, r.charges) * r.value) / 100;
}

/** Workshop staff (by designation) listed in Labour Charges Incentive even before they have labour in the month. */
export const isWorkshopRole = (role: string) => /mechanic|technician|specialist/i.test(role);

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
 * SQL: Labour Earned on the payslip for staff `s` (FIVE ? parameters, all the month). An entry in Incentive → Labour Charges
 * Incentive replaces the labour charges: a fixed amount (Rs.) is used as is, a % is that share of the charges. No entry = the charges.
 */
export const LABOR_PAY_SQL = `COALESCE((
  SELECT IF(li.mode = 'amount', li.value, ROUND(${LABOR_EARNINGS_SQL} * li.value / 100, 2))
  FROM labour_incentives li WHERE li.staff_id = s.id AND li.incentive_month = ?
), ${LABOR_EARNINGS_SQL})`;

/** SQL: the month's Labour Charges Incentive setting for staff `s` ('pct' / 'amount' / NULL; one ? parameter, the month). */
export const LABOR_MODE_SQL = `(SELECT li.mode FROM labour_incentives li WHERE li.staff_id = s.id AND li.incentive_month = ?)`;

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
