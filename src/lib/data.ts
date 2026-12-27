// Server-side read queries. Only import from Server Components / Server Actions.
import { warrantyPartsByInvoice } from './warranty-invoice';
import { query } from './db';
import { allowanceTotal, allowancesPaidTotal, resolveAllowances } from './allowances';
import { ADVANCES_SQL, BASIC_PAY_SQL, DEDUCTIONS_SQL, LABOR_EARNINGS_SQL, LABOR_MODE_SQL, LABOR_PAY_SQL, WORKING_DAYS_SQL, isWorkshopRole } from './payroll';
import type {
  Bank,
  BankTransaction,
  PartsIncentiveLine,
  PartsIncentiveRow,
  LabourIncentiveLine,
  LabourIncentiveRow,
  IncentiveMode,
  ActivityLog,
  Bike,
  Customer,
  Invoice,
  JobCard,
  LineItem,
  NavCounts,
  Part,
  Payment,
  PayrollRow,
  AttendanceRow,
  AttendanceStatus,
  AttendanceSummary,
  AllowanceCalc,
  AllowanceAssignment,
  AllowancePayment,
  AllowanceType,
  AllowancesPageData,
  BankCategory,
  CashCategory,
  FuelType,
  Expense,
  PurchaseInvoice,
  PurchaseItem,
  SupplierPayment,
  Quotation,
  Supplier,
  SalaryAdvance,
  SalaryDeduction,
  AdvancesPageData,
  SalesReport,
  ServiceReminder,
  ServiceCategory,
  Staff,
  SystemUser,
} from './types';
import type { ChangeRequest } from './approval-actions';

const ITEM_COLUMNS = `id, item_type AS type, part_id AS partId, staff_id AS staffId, description AS name, quantity AS qty, unit_price AS unitPrice, discount`;

async function itemsByParent(table: string, fk: string, ids: number[], extraColumns = '') {
  const map = new Map<number, LineItem[]>();
  if (ids.length === 0) return map;
  const rows = await query<LineItem & { parentId: number }>(
    `SELECT ${fk} AS parentId, ${ITEM_COLUMNS}${extraColumns} FROM ${table} WHERE ${fk} IN (?) ORDER BY id`,
    [ids],
  );
  for (const { parentId, ...item } of rows) {
    if (!map.has(parentId)) map.set(parentId, []);
    map.get(parentId)!.push(item);
  }
  return map;
}

// ---------------------------------------------------------------- nav / dashboard

export async function getNavCounts(user?: { id: number; role: string } | null): Promise<NavCounts> {
  const [row] = await query<Omit<NavCounts, 'pendingApprovals'>>(`
    SELECT
      (SELECT COUNT(*) FROM job_cards WHERE status <> 'Completed') AS activeJobs,
      (SELECT COUNT(*) FROM invoices WHERE total_amount > paid_amount) AS creditInvoices,
      (SELECT COUNT(*) FROM inventory_parts WHERE stock_qty <= min_stock_alert) AS lowStock,
      (SELECT COUNT(*) FROM service_reminders WHERE status = 'Pending' AND reminder_date <= CURDATE()) AS dueReminders`);
  return {
    activeJobs: Number(row.activeJobs),
    creditInvoices: Number(row.creditInvoices),
    lowStock: Number(row.lowStock),
    dueReminders: Number(row.dueReminders),
    pendingApprovals: user ? await countPendingApprovals(user) : 0,
  };
}

async function countPendingApprovals(user: { id: number; role: string }): Promise<number> {
  try {
    const [r] = await query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM change_requests WHERE status = 'Pending'${user.role === 'Admin' ? '' : ' AND requested_by_id = ?'}`,
      user.role === 'Admin' ? [] : [user.id],
    );
    return Number(r?.n ?? 0);
  } catch {
    return 0; // before the approvals migration
  }
}

/** Held changes: pending first, then the latest reviewed. Non-Admins see only their own. */
export async function getChangeRequests(user: { id: number; role: string }, opts: { history?: number } = {}): Promise<ChangeRequest[]> {
  const mine = user.role === 'Admin' ? '' : 'AND requested_by_id = ?';
  const params = user.role === 'Admin' ? [] : [user.id];
  const cols = `id, action_key AS actionKey, module_key AS module, kind, label, subject, args, status, requested_by_id AS requestedById,
    requested_by_name AS requestedBy, requested_at AS requestedAt, reviewed_by_name AS reviewedBy, reviewed_at AS reviewedAt,
    review_note AS reviewNote, result_message AS resultMessage, last_error AS lastError`;
  const [pending, done] = await Promise.all([
    query<ChangeRequest>(`SELECT ${cols} FROM change_requests WHERE status = 'Pending' ${mine} ORDER BY requested_at, id`, params),
    query<ChangeRequest>(`SELECT ${cols} FROM change_requests WHERE status <> 'Pending' ${mine} ORDER BY reviewed_at DESC, id DESC LIMIT ?`, [...params, opts.history ?? 100]),
  ]);
  return [...pending, ...done].map((r) => ({ ...r, args: (typeof r.args === 'string' ? JSON.parse(r.args) : r.args) as unknown[] }));
}

/** Sections and whether their Staff edits wait for approval. */
export async function getApprovalSettings(): Promise<Record<string, boolean>> {
  const rows = await query<{ m: string; e: number }>('SELECT module_key AS m, enabled AS e FROM approval_settings');
  return Object.fromEntries(rows.map((r) => [r.m, Boolean(Number(r.e))]));
}

/** Service reminders with bike & owner details. `dueOnly` = pending and dated today or earlier (for the 🔔). */
export async function getServiceReminders({ dueOnly = false } = {}): Promise<ServiceReminder[]> {
  return query<ServiceReminder>(`
    SELECT r.id, r.bike_id AS bikeId, b.customer_id AS customerId, r.reminder_date AS reminderDate, r.note, r.details, r.status,
           r.done_at AS doneAt, b.plate_number AS plateNumber, b.make_model AS makeModel, b.current_mileage AS mileage,
           c.full_name AS customerName, c.phone AS customerPhone
    FROM service_reminders r
    JOIN bikes b ON b.id = r.bike_id
    JOIN customers c ON c.id = b.customer_id
    ${dueOnly ? "WHERE r.status = 'Pending' AND r.reminder_date <= CURDATE()" : ''}
    ORDER BY r.status = 'Done', r.reminder_date, r.id`);
}

/** Unpaid credit per customer: { [customerId]: { amount, bills } } — for warnings when opening a job card. */
export async function getCreditByCustomer(): Promise<Record<number, { amount: number; bills: number }>> {
  const rows = await query<{ customerId: number; amount: number; bills: number }>(`
    SELECT customer_id AS customerId, SUM(total_amount - paid_amount) AS amount, COUNT(*) AS bills
    FROM invoices WHERE total_amount > paid_amount GROUP BY customer_id`);
  return Object.fromEntries(rows.map((r) => [r.customerId, { amount: Number(r.amount), bills: Number(r.bills) }]));
}

export async function getDashboardTotals() {
  const [row] = await query<{ outstanding: number; collected: number; billed: number }>(`
    SELECT COALESCE(SUM(GREATEST(total_amount - paid_amount, 0)), 0) AS outstanding,
           COALESCE(SUM(paid_amount), 0) AS collected,
           COALESCE(SUM(total_amount), 0) AS billed
    FROM invoices`);
  return { outstanding: Number(row.outstanding), collected: Number(row.collected), billed: Number(row.billed) };
}

export type PeriodFigures = { jobs: number; partsSold: number; credit: number; collected: number };

/** Dashboard "Today" / "This month" figures. `today` = YYYY-MM-DD, `month` = YYYY-MM (Sri Lanka dates). */
export async function getDashboardPeriods(today: string, month: string): Promise<{ today: PeriodFigures; month: PeriodFigures }> {
  const figures = async (dayExpr: (col: string) => string, value: string): Promise<PeriodFigures> => {
    const [row] = await query<PeriodFigures>(
      `SELECT
         (SELECT COUNT(*) FROM job_cards WHERE ${dayExpr('created_at')} = ?) AS jobs,
         (SELECT COALESCE(SUM(ii.quantity), 0) FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
            WHERE ii.item_type = 'part' AND ${dayExpr('i.invoice_date')} = ?) AS partsSold,
         (SELECT COALESCE(SUM(GREATEST(total_amount - paid_amount, 0)), 0) FROM invoices WHERE ${dayExpr('invoice_date')} = ?) AS credit,
         (SELECT COALESCE(SUM(amount), 0) FROM invoice_payments WHERE ${dayExpr('payment_date')} = ?) AS collected`,
      [value, value, value, value],
    );
    return { jobs: Number(row.jobs), partsSold: Number(row.partsSold), credit: Number(row.credit), collected: Number(row.collected) };
  };
  const [d, m] = await Promise.all([figures((c) => `DATE(${c})`, today), figures((c) => `DATE_FORMAT(${c}, '%Y-%m')`, month)]);
  return { today: d, month: m };
}

// ---------------------------------------------------------------- customers & bikes

export async function getCustomers(): Promise<Customer[]> {
  return query<Customer>(`
    SELECT id, customer_code AS code, full_name AS name, phone, nic_number AS nic, address, created_at AS createdAt
    FROM customers ORDER BY id DESC`);
}

export async function getCustomer(id: number): Promise<Customer | null> {
  const rows = await query<Customer>(
    `SELECT id, customer_code AS code, full_name AS name, phone, nic_number AS nic, address, created_at AS createdAt
     FROM customers WHERE id = ?`,
    [id],
  );
  return rows[0] ?? null;
}

export async function getBikes(customerId?: number): Promise<Bike[]> {
  return query<Bike>(
    `SELECT id, customer_id AS customerId, plate_number AS plateNumber, temp_number AS tempNumber, make_model AS makeModel,
            chassis_no AS chassisNo, engine_no AS engineNo, model_year AS year,
            COALESCE(fuel_type, (SELECT m.fuel_type FROM bike_models m WHERE m.name = bikes.make_model)) AS fuelType,
            current_mileage AS mileage
     FROM bikes ${customerId ? 'WHERE customer_id = ?' : ''} ORDER BY id`,
    customerId ? [customerId] : [],
  );
}

export async function getJobCountsByCustomer(): Promise<Record<number, number>> {
  const rows = await query<{ customerId: number; n: number }>('SELECT customer_id AS customerId, COUNT(*) AS n FROM job_cards GROUP BY customer_id');
  return Object.fromEntries(rows.map((r) => [r.customerId, Number(r.n)]));
}

// ---------------------------------------------------------------- staff & inventory

export async function getServiceCategories(): Promise<ServiceCategory[]> {
  return query<ServiceCategory>('SELECT id, name FROM service_categories ORDER BY name');
}

export async function getStaff(): Promise<Staff[]> {
  return query<Staff>(`
    SELECT id, employee_no AS employeeNo, full_name AS name, role, phone, base_salary AS baseSalary, pay_basis AS payBasis, overtime_rate AS overtimeRate,
           labor_share_pct AS laborPct
    FROM staff WHERE is_active = 1 ORDER BY id`);
}

export async function getParts(): Promise<Part[]> {
  return query<Part>(`
    SELECT id, sku, part_name AS name, category, cost_price AS costPrice, selling_price AS sellingPrice,
           stock_qty AS stock, min_stock_alert AS minStock, warranty
    FROM inventory_parts ORDER BY part_name`);
}

// ---------------------------------------------------------------- job cards

export async function getJobCards(opts: { activeOnly?: boolean; customerId?: number } = {}): Promise<JobCard[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.activeOnly) where.push(`j.status <> 'Completed'`);
  if (opts.customerId) {
    where.push('j.customer_id = ?');
    params.push(opts.customerId);
  }
  const jobs = await query<Omit<JobCard, 'items'>>(
    `SELECT j.id, j.job_number AS jobNumber, j.customer_id AS customerId, j.bike_id AS bikeId,
            j.mechanic_id AS mechanicId, j.service_types AS serviceTypes, j.reported_issues AS reportedIssues, j.odometer_in AS odometerIn,
            j.status, j.created_at AS createdAt,
            c.full_name AS customerName, c.phone AS customerPhone,
            b.plate_number AS plateNumber, b.make_model AS makeModel,
            s.full_name AS mechanicName, i.invoice_number AS invoiceNumber,
            q.quote_number AS quoteNumber, COALESCE(q.discount, 0) AS suggestedDiscount
     FROM job_cards j
     JOIN customers c ON c.id = j.customer_id
     JOIN bikes b ON b.id = j.bike_id
     LEFT JOIN staff s ON s.id = j.mechanic_id
     LEFT JOIN invoices i ON i.job_card_id = j.id
     LEFT JOIN quotations q ON q.id = j.quotation_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY j.created_at DESC, j.id DESC`,
    params,
  );
  const items = await itemsByParent(
    'job_card_items',
    'job_card_id',
    jobs.map((j) => j.id),
  );
  return jobs.map((j) => ({ ...j, items: items.get(j.id) ?? [] }));
}

// ---------------------------------------------------------------- quotations

export async function getQuotations(): Promise<Quotation[]> {
  const rows = await query<Omit<Quotation, 'items'>>(`
    SELECT q.id, q.quote_number AS quoteNumber, q.customer_id AS customerId, q.bike_id AS bikeId,
           q.quote_date AS date, q.valid_until AS validUntil, q.discount, q.status, q.notes,
           -- Details typed on the quotation win; otherwise use the linked customer / bike.
           COALESCE(NULLIF(q.guest_name, ''), c.full_name, '') AS customerName,
           COALESCE(NULLIF(q.guest_phone, ''), c.phone, '') AS customerPhone,
           c.address AS customerAddress,
           COALESCE(b.plate_number, NULLIF(q.guest_plate, ''), '') AS plateNumber,
           COALESCE(NULLIF(q.guest_model, ''), b.make_model, '') AS makeModel
    FROM quotations q
    LEFT JOIN customers c ON c.id = q.customer_id
    LEFT JOIN bikes b ON b.id = q.bike_id
    ORDER BY q.created_at DESC, q.id DESC`);
  const items = await itemsByParent(
    'quotation_items',
    'quotation_id',
    rows.map((q) => q.id),
  );
  return rows.map((q) => ({ ...q, items: items.get(q.id) ?? [] }));
}

// ---------------------------------------------------------------- invoices

export async function getInvoices(opts: { id?: number; customerId?: number; jobOnly?: boolean; partsSales?: boolean } = {}): Promise<Invoice[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.id) {
    where.push('inv.id = ?');
    params.push(opts.id);
  }
  if (opts.customerId) {
    where.push('inv.customer_id = ?');
    params.push(opts.customerId);
  }
  if (opts.jobOnly) where.push('inv.job_card_id IS NOT NULL');
  if (opts.partsSales) where.push('inv.is_parts_sale = 1');
  const rows = await query<Omit<Invoice, 'items' | 'payments' | 'warrantyParts'>>(
    `SELECT inv.id, inv.invoice_number AS invoiceNumber, inv.job_card_id AS jobCardId, j.job_number AS jobNumber,
            inv.customer_id AS customerId, inv.bike_id AS bikeId, inv.invoice_date AS date, inv.due_date AS dueDate,
            inv.payment_method AS paymentMethod, inv.status, inv.subtotal, inv.discount,
            inv.total_amount AS totalAmount, inv.paid_amount AS paidAmount,
            COALESCE(c.full_name, NULLIF(inv.guest_name, ''), 'Walk-in customer') AS customerName,
            COALESCE(c.phone, inv.guest_phone, '') AS customerPhone,
            COALESCE(b.plate_number, '') AS plateNumber, COALESCE(b.make_model, '') AS makeModel,
            inv.is_parts_sale AS isPartsSale, inv.next_service_km AS nextServiceKm, inv.cashier_name AS cashierName
     FROM invoices inv
     LEFT JOIN customers c ON c.id = inv.customer_id
     LEFT JOIN bikes b ON b.id = inv.bike_id
     LEFT JOIN job_cards j ON j.id = inv.job_card_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY inv.created_at DESC, inv.id DESC`,
    params,
  );
  const ids = rows.map((r) => r.id);
  const items = await itemsByParent('invoice_items', 'invoice_id', ids, ', warranty');
  const payments = new Map<number, Payment[]>();
  if (ids.length) {
    const prow = await query<Payment & { invoiceId: number }>(
      `SELECT ip.id, ip.invoice_id AS invoiceId, ip.payment_date AS date, ip.amount, ip.payment_method AS method, ip.note,
              ip.bank_id AS bankId, b.name AS bankName
       FROM invoice_payments ip LEFT JOIN banks b ON b.id = ip.bank_id WHERE ip.invoice_id IN (?) ORDER BY ip.id`,
      [ids],
    );
    for (const { invoiceId, ...p } of prow) {
      if (!payments.has(invoiceId)) payments.set(invoiceId, []);
      payments.get(invoiceId)!.push(p);
    }
  }
  const warranty = await warrantyPartsByInvoice(ids);
  return rows.map((r) => ({
    ...r,
    isPartsSale: Boolean(r.isPartsSale),
    items: items.get(r.id) ?? [],
    payments: payments.get(r.id) ?? [],
    warrantyParts: warranty.get(r.id) ?? [],
  }));
}

// ---------------------------------------------------------------- attendance

/** Every active staff member with their attendance on `date` (YYYY-MM-DD). */
export async function getAttendanceDay(date: string): Promise<AttendanceRow[]> {
  return query<AttendanceRow>(
    `SELECT s.id AS staffId, s.full_name AS name, s.role, a.status,
            TIME_FORMAT(a.check_in, '%H:%i') AS checkIn, TIME_FORMAT(a.check_out, '%H:%i') AS checkOut, a.note
     FROM staff s LEFT JOIN staff_attendance a ON a.staff_id = s.id AND a.att_date = ?
     WHERE s.is_active = 1 ORDER BY s.id`,
    [date],
  );
}

/** Present / Half Day / Absent / Leave counts per active staff member for a month (YYYY-MM). */
export async function getAttendanceMonth(month: string): Promise<AttendanceSummary[]> {
  const marks = await query<{ staffId: number; d: number; status: AttendanceStatus }>(
    `SELECT staff_id AS staffId, DAY(att_date) AS d, status FROM staff_attendance WHERE DATE_FORMAT(att_date, '%Y-%m') = ?`,
    [month],
  );
  const days = new Map<number, Record<number, AttendanceStatus>>();
  for (const m of marks) {
    const byDay = days.get(m.staffId) ?? {};
    byDay[Number(m.d)] = m.status;
    days.set(m.staffId, byDay);
  }
  const rows = await query<Omit<AttendanceSummary, 'days'> & { leaveDays: number }>(
    `SELECT s.id AS staffId, s.full_name AS name,
            COALESCE(SUM(a.status = 'Present'), 0) AS present,
            COALESCE(SUM(a.status = 'Half Day'), 0) AS halfDay,
            COALESCE(SUM(a.status = 'Absent'), 0) AS absent,
            COALESCE(SUM(a.status = 'Leave'), 0) AS leaveDays
     FROM staff s
     LEFT JOIN staff_attendance a ON a.staff_id = s.id AND DATE_FORMAT(a.att_date, '%Y-%m') = ?
     WHERE s.is_active = 1 GROUP BY s.id, s.full_name ORDER BY s.id`,
    [month],
  );
  return rows.map((r) => {
    const present = Number(r.present),
      halfDay = Number(r.halfDay);
    return { staffId: r.staffId, name: r.name, present, halfDay, absent: Number(r.absent), leave: Number(r.leaveDays), daysWorked: present + halfDay / 2, days: days.get(r.staffId) ?? {} };
  });
}

// ---------------------------------------------------------------- payroll

/** Part lines on invoices in the month that carry a staff member (entered by Employee No.). */
const PART_LINES_SQL = `FROM invoice_items ii
  JOIN invoices i ON i.id = ii.invoice_id
  LEFT JOIN inventory_parts p ON p.id = ii.part_id
  WHERE ii.item_type = 'part' AND ii.staff_id IS NOT NULL AND DATE_FORMAT(i.invoice_date, '%Y-%m') = ?`;

/** Parts Incentive tab: active staff plus anyone (even resigned) with part sales in the month. */
export async function getPartsIncentives(month: string): Promise<PartsIncentiveRow[]> {
  const rows = await query<Omit<PartsIncentiveRow, 'active'> & { active: number }>(
    `SELECT s.id AS staffId, s.employee_no AS employeeNo, s.full_name AS name, s.role, s.is_active AS active,
            COALESCE(x.qty, 0) AS partsQty, COALESCE(x.revenue, 0) AS revenue, COALESCE(x.cost, 0) AS cost,
            pi.mode, COALESCE(pi.value, 0) AS value
     FROM staff s
     LEFT JOIN (
       SELECT ii.staff_id, SUM(ii.quantity) AS qty, SUM(GREATEST(ii.quantity * ii.unit_price - ii.discount, 0)) AS revenue,
              SUM(ii.quantity * COALESCE(p.cost_price, 0)) AS cost
       ${PART_LINES_SQL}
       GROUP BY ii.staff_id
     ) x ON x.staff_id = s.id
     LEFT JOIN parts_incentives pi ON pi.staff_id = s.id AND pi.incentive_month = ?
     WHERE s.is_active = 1 OR x.staff_id IS NOT NULL
     ORDER BY s.id`,
    [month, month],
  );
  return rows.map((r) => ({
    ...r,
    active: Boolean(r.active),
    partsQty: Number(r.partsQty),
    revenue: Number(r.revenue),
    cost: Number(r.cost),
    value: Number(r.value),
  }));
}

/**
 * Labour lines credited to staff in a month — the same lines as "Labour Earned" in payroll: labour on invoices (invoice month)
 * and on job cards not invoiced yet (month the job card was opened); a line with no staff member goes to the job's mechanic.
 */
export async function getLabourIncentiveLines(month: string): Promise<LabourIncentiveLine[]> {
  const rows = await query<LabourIncentiveLine>(
    `SELECT 'inv' AS source, ii.id AS lineId, COALESCE(ii.staff_id, j.mechanic_id) AS staffId, i.id AS invoiceId, i.invoice_number AS invoiceNumber,
            j.job_number AS jobNumber, DATE_FORMAT(i.invoice_date, '%Y-%m-%d') AS date,
            COALESCE(c.full_name, NULLIF(i.guest_name, ''), 'Walk-in customer') AS customerName, b.plate_number AS plate,
            ii.description, ii.quantity AS qty, ii.unit_price AS unitPrice, ii.discount, GREATEST(ii.quantity * ii.unit_price - ii.discount, 0) AS amount
     FROM invoice_items ii
     JOIN invoices i ON i.id = ii.invoice_id
     LEFT JOIN job_cards j ON j.id = i.job_card_id
     LEFT JOIN customers c ON c.id = i.customer_id
     LEFT JOIN bikes b ON b.id = COALESCE(i.bike_id, j.bike_id)
     WHERE ii.item_type = 'labor' AND COALESCE(ii.staff_id, j.mechanic_id) IS NOT NULL AND DATE_FORMAT(i.invoice_date, '%Y-%m') = ?
     UNION ALL
     SELECT 'job', ji.id, COALESCE(ji.staff_id, j.mechanic_id), NULL, NULL, j.job_number, DATE_FORMAT(j.created_at, '%Y-%m-%d'),
            c.full_name, b.plate_number, ji.description, ji.quantity, ji.unit_price, ji.discount, GREATEST(ji.quantity * ji.unit_price - ji.discount, 0)
     FROM job_card_items ji
     JOIN job_cards j ON j.id = ji.job_card_id
     LEFT JOIN invoices i ON i.job_card_id = j.id
     LEFT JOIN customers c ON c.id = j.customer_id
     LEFT JOIN bikes b ON b.id = j.bike_id
     WHERE i.id IS NULL AND ji.item_type = 'labor' AND COALESCE(ji.staff_id, j.mechanic_id) IS NOT NULL AND DATE_FORMAT(j.created_at, '%Y-%m') = ?
     ORDER BY date, lineId`,
    [month, month],
  );
  return rows.map((r) => ({
    ...r,
    staffId: Number(r.staffId),
    qty: Number(r.qty),
    unitPrice: Number(r.unitPrice),
    discount: Number(r.discount),
    amount: Number(r.amount),
  }));
}

/** Labour Charges Incentive: workshop staff, plus anyone with labour charges or an incentive set in the month. */
export async function getLabourIncentives(month: string, lines: LabourIncentiveLine[]): Promise<LabourIncentiveRow[]> {
  const staff = await query<{ staffId: number; employeeNo: string | null; name: string; role: string; active: number; mode: IncentiveMode | null; value: number | null }>(
    `SELECT s.id AS staffId, s.employee_no AS employeeNo, s.full_name AS name, s.role, s.is_active AS active, li.mode, li.value
     FROM staff s LEFT JOIN labour_incentives li ON li.staff_id = s.id AND li.incentive_month = ?
     ORDER BY s.id`,
    [month],
  );
  const byStaff = new Map<number, { charges: number; jobs: Set<string> }>();
  for (const l of lines) {
    const t = byStaff.get(l.staffId) ?? { charges: 0, jobs: new Set<string>() };
    t.charges += l.amount;
    t.jobs.add(l.jobNumber ?? l.invoiceNumber ?? `${l.source}${l.lineId}`);
    byStaff.set(l.staffId, t);
  }
  return staff
    .filter((s) => (Number(s.active) && isWorkshopRole(s.role)) || byStaff.has(s.staffId) || s.mode)
    .map((s) => ({
      staffId: s.staffId,
      employeeNo: s.employeeNo,
      name: s.name,
      role: s.role,
      active: Boolean(Number(s.active)),
      jobs: byStaff.get(s.staffId)?.jobs.size ?? 0,
      charges: Math.round((byStaff.get(s.staffId)?.charges ?? 0) * 100) / 100,
      mode: s.mode,
      value: Number(s.value ?? 0),
    }));
}

export async function getPartsIncentiveLines(month: string): Promise<PartsIncentiveLine[]> {
  const rows = await query<PartsIncentiveLine>(
    `SELECT ii.id AS lineId, ii.staff_id AS staffId, i.id AS invoiceId, i.invoice_number AS invoiceNumber, i.invoice_date AS date,
            COALESCE(c.full_name, NULLIF(i.guest_name, ''), 'Walk-in customer') AS customerName,
            ii.description AS partName, ii.quantity AS qty, ii.unit_price AS unitPrice, ii.discount,
            GREATEST(ii.quantity * ii.unit_price - ii.discount, 0) AS amount, ii.quantity * COALESCE(p.cost_price, 0) AS cost
     ${PART_LINES_SQL.replace('WHERE', 'LEFT JOIN customers c ON c.id = i.customer_id\n  WHERE')}
     ORDER BY i.invoice_date, i.id, ii.id`,
    [month],
  );
  return rows.map((r) => ({
    ...r,
    qty: Number(r.qty),
    unitPrice: Number(r.unitPrice),
    discount: Number(r.discount),
    amount: Number(r.amount),
    cost: Number(r.cost),
  }));
}

export async function getPayroll(month: string): Promise<PayrollRow[]> {
  const rows = await query<Omit<PayrollRow, 'isPaid' | 'allowances' | 'allowanceTotal' | 'allowancesPaid'> & { isPaid: number }>(
    `SELECT s.id AS staffId, s.employee_no AS employeeNo, s.full_name AS name, s.role, s.phone,
            s.pay_basis AS payBasis, s.base_salary AS rate, ${BASIC_PAY_SQL} AS baseSalary,
            s.overtime_rate AS overtimeRate, s.labor_share_pct AS laborPct,
            ${WORKING_DAYS_SQL} AS workingDays,
            COALESCE(p.overtime_hours, 0) AS overtimeHours,
            COALESCE(p.commission_bonus, 0) AS commissionBonus,
            ${ADVANCES_SQL} AS advances, COALESCE(p.advances_deducted, 0) AS typedAdvance, ${DEDUCTIONS_SQL} AS deductions,
            -- Labour Earned: the Labour Charges Incentive entry if one is made for the month, else the labour charges.
            ${LABOR_PAY_SQL} AS laborEarnings, ${LABOR_EARNINGS_SQL} AS laborCharges, ${LABOR_MODE_SQL} AS laborMode,
            -- Parts sales this person rang up as cashier in the month (matched by name: "Preethi" also counts "Preethi Abeyrathne").
            COALESCE((
              SELECT SUM(ii.quantity) FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
              WHERE i.is_parts_sale = 1 AND ii.item_type = 'part' AND (i.cashier_name = s.full_name OR i.cashier_name LIKE CONCAT(s.full_name, ' %'))
                AND DATE_FORMAT(i.invoice_date, '%Y-%m') = ?
            ), 0) AS partsSold,
            (SELECT COUNT(*) FROM invoices i
              WHERE i.is_parts_sale = 1 AND (i.cashier_name = s.full_name OR i.cashier_name LIKE CONCAT(s.full_name, ' %')) AND DATE_FORMAT(i.invoice_date, '%Y-%m') = ?) AS partsSales,
            (SELECT COALESCE(SUM(i.total_amount), 0) FROM invoices i
              WHERE i.is_parts_sale = 1 AND (i.cashier_name = s.full_name OR i.cashier_name LIKE CONCAT(s.full_name, ' %')) AND DATE_FORMAT(i.invoice_date, '%Y-%m') = ?) AS partsSalesValue,
            COALESCE(p.is_paid, 0) AS isPaid, p.paid_at AS paidAt, p.pay_method AS payMethod, bk.name AS bankName
     FROM staff s
     LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
     LEFT JOIN banks bk ON bk.id = p.bank_id
     WHERE s.is_active = 1
     ORDER BY s.id`,
    [month, month, month, month, month, month, month, month, month, month, month, month, month, month, month, month],
  );
  // Allowances assigned in Staff & Payroll → Allowances (as paid, for paid payslips).
  const allow = await resolveAllowances(
    month,
    rows.map((r) => ({ staffId: r.staffId, baseSalary: Number(r.baseSalary), isPaid: Boolean(r.isPaid) })),
  );
  return rows.map((r) => ({
    ...r,
    baseSalary: Number(r.baseSalary),
    rate: Number(r.rate),
    laborEarnings: Number(r.laborEarnings),
    laborCharges: Number(r.laborCharges),
    laborMode: r.laborMode ?? null,
    workingDays: Number(r.workingDays),
    allowances: allow.get(r.staffId) ?? [],
    allowanceTotal: allowanceTotal(allow.get(r.staffId) ?? []),
    allowancesPaid: allowancesPaidTotal(allow.get(r.staffId) ?? []),
    laborPct: r.laborPct === null ? null : Number(r.laborPct),
    advances: Number(r.advances),
    typedAdvance: Number(r.typedAdvance),
    deductions: Number(r.deductions),
    partsSold: Number(r.partsSold),
    partsSales: Number(r.partsSales),
    partsSalesValue: Number(r.partsSalesValue),
    isPaid: Boolean(r.isPaid),
  }));
}

/** Every dated salary advance in a month (YYYY-MM), oldest first. */
export async function getSalaryAdvances(month: string): Promise<SalaryAdvance[]> {
  return query<SalaryAdvance>(
    `SELECT sa.id, sa.staff_id AS staffId, sa.adv_date AS date, sa.amount, sa.note, sa.pay_method AS method, b.name AS bankName
     FROM salary_advances sa
     LEFT JOIN bank_transactions t ON t.salary_advance_id = sa.id
     LEFT JOIN banks b ON b.id = t.bank_id
     WHERE DATE_FORMAT(sa.adv_date, '%Y-%m') = ? ORDER BY sa.adv_date, sa.id`,
    [month],
  );
}

/** Every deduction in a month (YYYY-MM), oldest first. */
export async function getSalaryDeductions(month: string): Promise<SalaryDeduction[]> {
  const rows = await query<SalaryDeduction>(
    `SELECT id, staff_id AS staffId, ded_date AS date, amount, reason
     FROM salary_deductions WHERE DATE_FORMAT(ded_date, '%Y-%m') = ? ORDER BY ded_date, id`,
    [month],
  );
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}

/** Staff & Payroll → Advances & Deductions: active staff (and whether the month's salary is paid), the month's advances and deductions. */
export async function getAdvancesPage(month: string): Promise<AdvancesPageData> {
  const [staff, advances, deductions] = await Promise.all([
    query<{ id: number; name: string; employeeNo: string | null; salaryPaid: number }>(
      `SELECT s.id, s.full_name AS name, s.employee_no AS employeeNo, COALESCE(p.is_paid, 0) AS salaryPaid
       FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
       WHERE s.is_active = 1 ORDER BY s.full_name`,
      [month],
    ),
    getSalaryAdvances(month),
    getSalaryDeductions(month),
  ]);
  return {
    month,
    staff: staff.map((s) => ({ ...s, salaryPaid: Boolean(Number(s.salaryPaid)) })),
    advances: advances.map((a) => ({ ...a, amount: Number(a.amount) })),
    deductions,
  };
}

// ---------------------------------------------------------------- system users

export async function getSystemUsers(): Promise<SystemUser[]> {
  const rows = await query<Omit<SystemUser, 'isActive'> & { isActive: number }>(`
    SELECT id, full_name AS name, username, email, phone, role, permissions, is_active AS isActive,
           last_login_at AS lastLoginAt, created_at AS createdAt
    FROM users ORDER BY is_active DESC, full_name`);
  return rows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
}

// ---------------------------------------------------------------- activity log

export async function getActivityLogs(module?: string, limit = 300): Promise<ActivityLog[]> {
  return query<ActivityLog>(
    `SELECT id, module, action_description AS action, performed_by AS user, created_at AS timestamp
     FROM activity_logs ${module ? 'WHERE module = ?' : ''}
     ORDER BY created_at DESC, id DESC LIMIT ?`,
    module ? [module, limit] : [limit],
  );
}

// ---------------------------------------------------------------- suppliers, purchases & cash book

export async function getSuppliers(): Promise<Supplier[]> {
  return query<Supplier>('SELECT id, name, phone, address FROM suppliers ORDER BY name');
}

/**
 * Supplier invoices, newest first.
 * `month` (YYYY-MM): those dated or paid in the month, plus any credit/cheque bill not Done yet (whatever its date).
 */
export async function getPurchaseInvoices({ month, creditOnly = false }: { month?: string; creditOnly?: boolean } = {}): Promise<PurchaseInvoice[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (creditOnly) where.push("pi.payment_type IN ('Credit', 'Cheque')");
  if (month) {
    where.push(
      "(DATE_FORMAT(pi.bill_date, '%Y-%m') = ? OR EXISTS (SELECT 1 FROM purchase_payments pp WHERE pp.purchase_id = pi.id AND DATE_FORMAT(pp.pay_date, '%Y-%m') = ?) OR (pi.payment_type <> 'Cash' AND pi.status <> 'Done'))",
    );
    params.push(month, month);
  }
  const rows = await query<Omit<PurchaseInvoice, 'items' | 'payments'>>(
    `SELECT pi.id, pi.supplier_id AS supplierId, s.name AS supplierName, s.phone AS supplierPhone, pi.bill_no AS billNo,
            pi.bill_date AS billDate, pi.credit_days AS creditDays, pi.delivery_date AS deliveryDate, pi.order_no AS orderNo, pi.total, pi.paid_amount AS paidAmount, pi.payment_type AS paymentType, pi.due_date AS dueDate,
            pi.cheque_no AS chequeNo, pi.cheque_bank AS chequeBank, pi.cheque_status AS chequeStatus, pi.status, pi.paid_date AS paidDate, pi.note,
            pi.created_at AS createdAt
     FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY pi.bill_date DESC, pi.id DESC`,
    params,
  );
  const ids = rows.map((r) => r.id);
  const items = new Map<number, PurchaseItem[]>();
  const pays = new Map<number, SupplierPayment[]>();
  if (ids.length) {
    const prows = await query<SupplierPayment & { purchaseId: number }>(
      `SELECT pp.id, pp.purchase_id AS purchaseId, pp.pay_date AS date, pp.amount, pp.method, pp.cheque_no AS chequeNo, pp.cheque_status AS chequeStatus,
              pp.note, b.name AS bankName
       FROM purchase_payments pp
       LEFT JOIN bank_transactions t ON t.purchase_payment_id = pp.id
       LEFT JOIN banks b ON b.id = t.bank_id
       WHERE pp.purchase_id IN (?) ORDER BY pp.pay_date, pp.id`,
      [ids],
    );
    for (const { purchaseId, ...p } of prows) (pays.get(purchaseId) ?? pays.set(purchaseId, []).get(purchaseId)!).push({ ...p, amount: Number(p.amount) });
    const lines = await query<PurchaseItem & { purchaseId: number }>(
      `SELECT purchase_id AS purchaseId, part_id AS partId, description AS name, quantity AS qty, unit_cost AS unitCost, discount
       FROM purchase_invoice_items WHERE purchase_id IN (?) ORDER BY id`,
      [ids],
    );
    for (const { purchaseId, ...l } of lines) {
      if (!items.has(purchaseId)) items.set(purchaseId, []);
      items.get(purchaseId)!.push({ ...l, unitCost: Number(l.unitCost), discount: Number(l.discount) });
    }
  }
  return rows.map((r) => ({ ...r, total: Number(r.total), paidAmount: Number(r.paidAmount), items: items.get(r.id) ?? [], payments: pays.get(r.id) ?? [] }));
}

/** Cash Ledger expenses: everything dated or paid in the month (YYYY-MM), plus due payments not Done yet. */
export async function getExpenses(month: string): Promise<Expense[]> {
  const rows = await query<Expense>(
    `SELECT id, exp_date AS date, category, subcategory, description, amount, pay_type AS payType, due_date AS dueDate, status, paid_date AS paidDate
     FROM expenses
     WHERE DATE_FORMAT(exp_date, '%Y-%m') = ? OR DATE_FORMAT(paid_date, '%Y-%m') = ? OR (pay_type = 'Due' AND status <> 'Done')
     ORDER BY exp_date DESC, id DESC`,
    [month, month],
  );
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}

// ---------------------------------------------------------------- reports

/** Sales & income summary for invoice dates from–to (inclusive, YYYY-MM-DD). */
export async function getSalesReport(from: string, to: string): Promise<SalesReport> {
  const [[head], [lines], received, days, list] = await Promise.all([
    query<{ bills: number; jobBills: number; partsSaleBills: number; totalSales: number; billDiscounts: number; creditOutstanding: number }>(
      `SELECT COUNT(*) AS bills,
              COALESCE(SUM(job_card_id IS NOT NULL), 0) AS jobBills,
              COALESCE(SUM(is_parts_sale = 1), 0) AS partsSaleBills,
              COALESCE(SUM(total_amount), 0) AS totalSales,
              COALESCE(SUM(discount), 0) AS billDiscounts,
              COALESCE(SUM(GREATEST(total_amount - paid_amount, 0)), 0) AS creditOutstanding
       FROM invoices WHERE invoice_date BETWEEN ? AND ?`,
      [from, to],
    ),
    query<{ partsValue: number; laborValue: number; lineDiscounts: number }>(
      `SELECT COALESCE(SUM(CASE WHEN ii.item_type = 'part' THEN GREATEST(ii.quantity * ii.unit_price - ii.discount, 0) END), 0) AS partsValue,
              COALESCE(SUM(CASE WHEN ii.item_type = 'labor' THEN GREATEST(ii.quantity * ii.unit_price - ii.discount, 0) END), 0) AS laborValue,
              COALESCE(SUM(ii.discount), 0) AS lineDiscounts
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.invoice_date BETWEEN ? AND ?`,
      [from, to],
    ),
    query<{ method: string; amount: number }>(
      `SELECT payment_method AS method, SUM(amount) AS amount FROM invoice_payments
       WHERE payment_date BETWEEN ? AND ? GROUP BY payment_method ORDER BY amount DESC`,
      [from, to],
    ),
    query<{ date: string; bills: number; sales: number; received: number }>(
      `SELECT d.date, COALESCE(s.bills, 0) AS bills, COALESCE(s.sales, 0) AS sales, COALESCE(p.received, 0) AS received
       FROM (SELECT invoice_date AS date FROM invoices WHERE invoice_date BETWEEN ? AND ?
             UNION SELECT payment_date FROM invoice_payments WHERE payment_date BETWEEN ? AND ?) d
       LEFT JOIN (SELECT invoice_date, COUNT(*) AS bills, SUM(total_amount) AS sales FROM invoices
                  WHERE invoice_date BETWEEN ? AND ? GROUP BY invoice_date) s ON s.invoice_date = d.date
       LEFT JOIN (SELECT payment_date, SUM(amount) AS received FROM invoice_payments
                  WHERE payment_date BETWEEN ? AND ? GROUP BY payment_date) p ON p.payment_date = d.date
       ORDER BY d.date`,
      [from, to, from, to, from, to, from, to],
    ),
    query<{ id: number; number: string; date: string; customer: string; isPartsSale: number; total: number; paid: number; status: string }>(
      `SELECT inv.id, inv.invoice_number AS number, inv.invoice_date AS date,
              COALESCE(c.full_name, NULLIF(inv.guest_name, ''), 'Walk-in customer') AS customer,
              inv.is_parts_sale AS isPartsSale, inv.total_amount AS total, inv.paid_amount AS paid, inv.status
       FROM invoices inv LEFT JOIN customers c ON c.id = inv.customer_id
       WHERE inv.invoice_date BETWEEN ? AND ? ORDER BY inv.invoice_date, inv.id`,
      [from, to],
    ),
  ]);
  const rec = received.map((r) => ({ method: r.method, amount: Number(r.amount) }));
  return {
    from,
    to,
    bills: Number(head.bills),
    jobBills: Number(head.jobBills),
    partsSaleBills: Number(head.partsSaleBills),
    totalSales: Number(head.totalSales),
    partsValue: Number(lines.partsValue),
    laborValue: Number(lines.laborValue),
    lineDiscounts: Number(lines.lineDiscounts),
    billDiscounts: Number(head.billDiscounts),
    received: rec,
    receivedTotal: rec.reduce((s, r) => s + r.amount, 0),
    creditOutstanding: Number(head.creditOutstanding),
    days: days.map((d) => ({ date: d.date, bills: Number(d.bills), sales: Number(d.sales), received: Number(d.received) })),
    list: list.map((l) => ({
      id: l.id,
      number: l.number,
      date: l.date,
      customer: l.customer,
      kind: l.isPartsSale ? 'Parts sale' : 'Job',
      total: Number(l.total),
      paid: Number(l.paid),
      status: l.status,
    })),
  };
}

/** Settings → Cash Categories (cash in first, then alphabetical). */
export async function getCashCategories(): Promise<CashCategory[]> {
  const rows = await query<{ id: number; name: string; flow: 'in' | 'out'; isExpense: number; canBeDue: number }>(
    'SELECT id, name, flow, is_expense AS isExpense, can_be_due AS canBeDue FROM cash_categories ORDER BY flow, name',
  );
  const subs = await query<{ id: number; categoryId: number; name: string }>(
    'SELECT id, category_id AS categoryId, name FROM cash_subcategories ORDER BY name',
  );
  return rows.map((r) => ({
    ...r,
    isExpense: Boolean(r.isExpense),
    canBeDue: Boolean(r.canBeDue),
    subcategories: subs.filter((s) => s.categoryId === r.id).map(({ id, name }) => ({ id, name })),
  }));
}

/** Cash that moved through the workshop outside the cash ledger's own entries (shown on the Cash Ledger automatically). */
export interface CashMovement {
  key: string;
  date: string;
  description: string;
  category: 'Customer Payment' | 'Salary Advance' | 'Salary Payment' | 'Supplier Payment';
  cashIn: number;
  cashOut: number;
  /** Supplier payments: who was paid (supplier sub-ledger). */
  supplierId?: number;
  supplierName?: string;
}

/** Cash payments from customers, salary advances and salaries paid — in the month (YYYY-MM). */
export async function getCashMovements(month: string): Promise<CashMovement[]> {
  const [payments, advances, salaries, supplierPays] = await Promise.all([
    query<{ id: number; date: string; amount: number; invoice: string; customer: string | null }>(
      `SELECT ip.id, ip.payment_date AS date, ip.amount, i.invoice_number AS invoice,
              COALESCE(c.full_name, i.guest_name) AS customer
       FROM invoice_payments ip
       JOIN invoices i ON i.id = ip.invoice_id
       LEFT JOIN customers c ON c.id = i.customer_id
       WHERE ip.payment_method = 'Cash' AND DATE_FORMAT(ip.payment_date, '%Y-%m') = ?`,
      [month],
    ),
    query<{ id: number; date: string; amount: number; name: string; note: string | null }>(
      `SELECT a.id, a.adv_date AS date, a.amount, s.full_name AS name, a.note
       FROM salary_advances a JOIN staff s ON s.id = a.staff_id
       WHERE a.pay_method = 'Cash' AND DATE_FORMAT(a.adv_date, '%Y-%m') = ?`,
      [month],
    ),
    query<{ id: number; date: string; amount: number; name: string; payMonth: string }>(
      `SELECT p.id, DATE(p.paid_at) AS date, p.net_payable AS amount, s.full_name AS name, p.payroll_month AS payMonth
       FROM payroll_records p JOIN staff s ON s.id = p.staff_id
       WHERE p.is_paid = 1 AND p.paid_at IS NOT NULL AND COALESCE(p.net_payable, 0) > 0 AND COALESCE(p.pay_method, 'Cash') = 'Cash'
         AND DATE_FORMAT(p.paid_at, '%Y-%m') = ?`,
      [month],
    ),
    query<{ id: number; date: string; amount: number; supplierId: number; supplier: string; billNo: string | null; type: string; total: number }>(
      `SELECT pp.id, pp.pay_date AS date, pp.amount, pi.supplier_id AS supplierId, s.name AS supplier, pi.bill_no AS billNo, pi.payment_type AS type, pi.total
       FROM purchase_payments pp JOIN purchase_invoices pi ON pi.id = pp.purchase_id JOIN suppliers s ON s.id = pi.supplier_id
       WHERE pp.method = 'Cash' AND DATE_FORMAT(pp.pay_date, '%Y-%m') = ?`,
      [month],
    ),
  ]);
  return [
    ...supplierPays.map((p) => ({
      key: `pp${p.id}`,
      date: p.date,
      description: `${p.supplier}${p.billNo ? ` — invoice #${p.billNo}` : ''}${p.type === 'Cash' ? '' : Number(p.amount) < Number(p.total) ? ' (part payment)' : ' (credit bill paid)'}`,
      category: 'Supplier Payment' as const,
      cashIn: 0,
      cashOut: Number(p.amount),
      supplierId: p.supplierId,
      supplierName: p.supplier,
    })),
    ...payments.map((p) => ({
      key: `ip${p.id}`,
      date: p.date,
      description: `${p.invoice}${p.customer ? ` — ${p.customer}` : ''}`,
      category: 'Customer Payment' as const,
      cashIn: Number(p.amount),
      cashOut: 0,
    })),
    ...advances.map((a) => ({
      key: `sa${a.id}`,
      date: a.date,
      description: `${a.name}${a.note ? ` — ${a.note}` : ''}`,
      category: 'Salary Advance' as const,
      cashIn: 0,
      cashOut: Number(a.amount),
    })),
    ...salaries.map((s) => ({
      key: `pr${s.id}`,
      date: s.date,
      description: `${s.name} — salary for ${s.payMonth}`,
      category: 'Salary Payment' as const,
      cashIn: 0,
      cashOut: Number(s.amount),
    })),
  ];
}

/** Cash in hand at the start of a day (YYYY-MM-DD): every cash movement before it, by the same rules as the Cash Ledger. */
export async function getCashOpening(date: string): Promise<number> {
  const [row] = await query<{ total: number }>(
    `SELECT
       (SELECT COALESCE(SUM(CASE WHEN cc.flow = 'in' THEN e.amount ELSE -e.amount END), 0)
          FROM expenses e LEFT JOIN cash_categories cc ON cc.name = e.category
          WHERE (e.pay_type = 'Cash' AND e.exp_date < ?) OR (e.pay_type = 'Due' AND e.status = 'Done' AND e.paid_date < ?))
     - (SELECT COALESCE(SUM(amount), 0) FROM purchase_payments WHERE method = 'Cash' AND pay_date < ?)
     + (SELECT COALESCE(SUM(amount), 0) FROM invoice_payments WHERE payment_method = 'Cash' AND payment_date < ?)
     - (SELECT COALESCE(SUM(amount), 0) FROM salary_advances WHERE pay_method = 'Cash' AND adv_date < ?)
     - (SELECT COALESCE(SUM(net_payable), 0) FROM payroll_records WHERE is_paid = 1 AND paid_at IS NOT NULL AND COALESCE(pay_method, 'Cash') = 'Cash' AND DATE(paid_at) < ?)
     AS total`,
    [date, date, date, date, date, date],
  );
  return Number(row?.total) || 0;
}

/** Settings → Bike Models, with how many registered bikes use each. */
export async function getBikeModels(): Promise<{ id: number; name: string; fuelType: FuelType | null; bikes: number }[]> {
  const rows = await query<{ id: number; name: string; fuelType: FuelType | null; bikes: number }>(
    `SELECT m.id, m.name, m.fuel_type AS fuelType, (SELECT COUNT(*) FROM bikes b WHERE b.make_model = m.name) AS bikes
     FROM bike_models m ORDER BY m.name`,
  );
  return rows.map((r) => ({ ...r, bikes: Number(r.bikes) }));
}

/** Pending service reminders that have a note, per bike — shown under the description when opening a job card. */
export async function getReminderNotesByBike(): Promise<Record<number, { date: string; note: string }[]>> {
  const rows = await query<{ bikeId: number; date: string; note: string }>(
    `SELECT bike_id AS bikeId, reminder_date AS date, note FROM service_reminders
     WHERE status = 'Pending' AND note IS NOT NULL AND TRIM(note) <> '' ORDER BY reminder_date, id`,
  );
  const out: Record<number, { date: string; note: string }[]> = {};
  for (const r of rows) (out[r.bikeId] ??= []).push({ date: r.date, note: r.note });
  return out;
}

// ---------------------------------------------------------------- bank ledger

/** Money in for a bank transaction type (+) or out (−). */
const BANK_SIGN_SQL = `CASE WHEN t.txn_type = 'Withdrawal' THEN -t.amount ELSE t.amount END`;

export async function getBanks(): Promise<Bank[]> {
  const rows = await query<Bank>(
    `SELECT b.id, b.name, b.account_no AS accountNo, b.branch, b.opening_balance AS openingBalance,
            b.opening_balance + COALESCE((SELECT SUM(${BANK_SIGN_SQL}) FROM bank_transactions t WHERE t.bank_id = b.id AND t.txn_date <= CURDATE()), 0) AS balance,
            COALESCE((SELECT SUM(t.amount) FROM bank_transactions t WHERE t.bank_id = b.id AND t.txn_date > CURDATE() AND t.txn_type = 'Withdrawal'), 0) AS postDated,
            (SELECT COUNT(*) FROM bank_transactions t WHERE t.bank_id = b.id) AS txnCount
     FROM banks b WHERE b.is_active = 1 ORDER BY b.id`,
  );
  return rows.map((r) => ({ ...r, openingBalance: Number(r.openingBalance), balance: Number(r.balance), postDated: Number(r.postDated), txnCount: Number(r.txnCount) }));
}

/** Staff & Payroll → Allowances: allowance types, how many payslips / payments use each, and how many employees have it. */
export async function getAllowanceTypes(): Promise<AllowanceType[]> {
  const rows = await query<{ id: number; name: string; calc: AllowanceCalc; defaultRate: number; isActive: number; used: number; assigned: number }>(
    `SELECT t.id, t.name, t.calc, t.default_rate AS defaultRate, t.is_active AS isActive,
            (SELECT COUNT(*) FROM payroll_allowances pa WHERE pa.allowance_id = t.id)
              + (SELECT COUNT(*) FROM allowance_payments ap WHERE ap.allowance_id = t.id) AS used,
            (SELECT COUNT(*) FROM staff_allowances sa JOIN staff s ON s.id = sa.staff_id WHERE sa.allowance_id = t.id AND s.is_active = 1) AS assigned
     FROM allowance_types t ORDER BY t.is_active DESC, t.name`,
  );
  return rows.map((r) => ({ ...r, defaultRate: Number(r.defaultRate), isActive: Boolean(r.isActive), used: Number(r.used), assigned: Number(r.assigned) }));
}

/** Staff & Payroll → Allowances: types, who has which, each employee's allowances for the month, and the payments made. */
export async function getAllowancesPage(month: string): Promise<AllowancesPageData> {
  const [types, staffRows, assignments, payments] = await Promise.all([
    getAllowanceTypes(),
    query<{ id: number; name: string; employeeNo: string | null; role: string; baseSalary: number; isPaid: number }>(
      `SELECT s.id, s.full_name AS name, s.employee_no AS employeeNo, s.role, ${BASIC_PAY_SQL} AS baseSalary, COALESCE(p.is_paid, 0) AS isPaid
       FROM staff s LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
       WHERE s.is_active = 1 ORDER BY s.full_name`,
      [month, month],
    ),
    query<AllowanceAssignment>(
      `SELECT sa.staff_id AS staffId, sa.allowance_id AS allowanceId, sa.rate FROM staff_allowances sa JOIN staff s ON s.id = sa.staff_id WHERE s.is_active = 1`,
    ),
    query<AllowancePayment>(
      `SELECT ap.id, ap.staff_id AS staffId, s.full_name AS staffName, ap.allowance_id AS allowanceId, t.name AS allowanceName, ap.pay_month AS month,
              DATE_FORMAT(ap.pay_date, '%Y-%m-%d') AS date, ap.amount, ap.method, b.name AS bankName, ap.note
       FROM allowance_payments ap
       JOIN staff s ON s.id = ap.staff_id
       JOIN allowance_types t ON t.id = ap.allowance_id
       LEFT JOIN banks b ON b.id = ap.bank_id
       WHERE ap.pay_month = ? ORDER BY ap.pay_date DESC, ap.id DESC`,
      [month],
    ),
  ]);
  const staff = staffRows.map((s) => ({ ...s, baseSalary: Number(s.baseSalary) }));
  const allow = await resolveAllowances(
    month,
    staff.map((s) => ({ staffId: s.id, baseSalary: s.baseSalary, isPaid: Boolean(s.isPaid) })),
  );
  return {
    month,
    types,
    staff: staff.map(({ isPaid: _paid, ...s }) => s),
    assignments: assignments.map((a) => ({ ...a, rate: a.rate === null ? null : Number(a.rate) })),
    rows: staff.map((s) => ({ staffId: s.id, salaryPaid: Boolean(s.isPaid), allowances: allow.get(s.id) ?? [] })),
    payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
  };
}

export async function getBankCategories(): Promise<BankCategory[]> {
  const rows = await query<BankCategory>(
    `SELECT c.id, c.name, c.kind, (SELECT COUNT(*) FROM bank_transactions t WHERE t.category = c.name) AS used FROM bank_withdrawal_categories c ORDER BY FIELD(c.kind, 'income', 'expense', 'drawings'), c.name`,
  );
  return rows.map((r) => ({ ...r, used: Number(r.used) }));
}

export async function getBankTransactions(): Promise<BankTransaction[]> {
  const rows = await query<BankTransaction>(
    `SELECT t.id, t.bank_id AS bankId, t.txn_date AS date, t.txn_type AS type, t.amount, t.description, t.expense_id AS expenseId, t.category,
            c.kind AS categoryKind, t.invoice_payment_id AS invoicePaymentId, i.invoice_number AS invoiceNumber, t.payroll_record_id AS payrollRecordId,
            ap.id AS allowancePaymentId, t.purchase_payment_id AS purchasePaymentId, t.salary_advance_id AS salaryAdvanceId,
            pi.supplier_id AS supplierId, sp.name AS supplierName, pi.bill_no AS billNo
     FROM bank_transactions t
     LEFT JOIN allowance_payments ap ON ap.bank_txn_id = t.id
     LEFT JOIN purchase_payments pp ON pp.id = t.purchase_payment_id
     LEFT JOIN purchase_invoices pi ON pi.id = pp.purchase_id
     LEFT JOIN suppliers sp ON sp.id = pi.supplier_id
     LEFT JOIN bank_withdrawal_categories c ON c.name = t.category
     LEFT JOIN invoice_payments ip ON ip.id = t.invoice_payment_id
     LEFT JOIN invoices i ON i.id = ip.invoice_id
     ORDER BY t.txn_date DESC, t.id DESC`,
  );
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}
