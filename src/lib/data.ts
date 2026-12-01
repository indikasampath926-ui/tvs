// Server-side read queries. Only import from Server Components / Server Actions.
import { query } from './db';
import { LABOR_EARNINGS_SQL } from './payroll';
import type {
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
  Quotation,
  ServiceCategory,
  Staff,
  SystemUser,
} from './types';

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

export async function getNavCounts(): Promise<NavCounts> {
  const [row] = await query<NavCounts>(`
    SELECT
      (SELECT COUNT(*) FROM job_cards WHERE status <> 'Completed') AS activeJobs,
      (SELECT COUNT(*) FROM invoices WHERE total_amount > paid_amount) AS creditInvoices,
      (SELECT COUNT(*) FROM inventory_parts WHERE stock_qty <= min_stock_alert) AS lowStock`);
  return {
    activeJobs: Number(row.activeJobs),
    creditInvoices: Number(row.creditInvoices),
    lowStock: Number(row.lowStock),
  };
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
  const [d, m] = await Promise.all([
    figures((c) => `DATE(${c})`, today),
    figures((c) => `DATE_FORMAT(${c}, '%Y-%m')`, month),
  ]);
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
    `SELECT id, customer_id AS customerId, plate_number AS plateNumber, make_model AS makeModel,
            chassis_no AS chassisNo, engine_no AS engineNo, model_year AS year, current_mileage AS mileage
     FROM bikes ${customerId ? 'WHERE customer_id = ?' : ''} ORDER BY id`,
    customerId ? [customerId] : [],
  );
}

export async function getJobCountsByCustomer(): Promise<Record<number, number>> {
  const rows = await query<{ customerId: number; n: number }>(
    'SELECT customer_id AS customerId, COUNT(*) AS n FROM job_cards GROUP BY customer_id',
  );
  return Object.fromEntries(rows.map((r) => [r.customerId, Number(r.n)]));
}

// ---------------------------------------------------------------- staff & inventory

export async function getServiceCategories(): Promise<ServiceCategory[]> {
  return query<ServiceCategory>('SELECT id, name FROM service_categories ORDER BY name');
}

export async function getStaff(): Promise<Staff[]> {
  return query<Staff>(`
    SELECT id, full_name AS name, role, phone, base_salary AS baseSalary, overtime_rate AS overtimeRate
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
            j.mechanic_id AS mechanicId, j.reported_issues AS reportedIssues, j.odometer_in AS odometerIn,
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
  const items = await itemsByParent('job_card_items', 'job_card_id', jobs.map((j) => j.id));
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
  const items = await itemsByParent('quotation_items', 'quotation_id', rows.map((q) => q.id));
  return rows.map((q) => ({ ...q, items: items.get(q.id) ?? [] }));
}

// ---------------------------------------------------------------- invoices

export async function getInvoices(opts: { customerId?: number; jobOnly?: boolean } = {}): Promise<Invoice[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.customerId) {
    where.push('inv.customer_id = ?');
    params.push(opts.customerId);
  }
  if (opts.jobOnly) where.push('inv.job_card_id IS NOT NULL');
  const rows = await query<Omit<Invoice, 'items' | 'payments'>>(
    `SELECT inv.id, inv.invoice_number AS invoiceNumber, inv.job_card_id AS jobCardId, j.job_number AS jobNumber,
            inv.customer_id AS customerId, inv.bike_id AS bikeId, inv.invoice_date AS date, inv.due_date AS dueDate,
            inv.payment_method AS paymentMethod, inv.status, inv.subtotal, inv.discount,
            inv.total_amount AS totalAmount, inv.paid_amount AS paidAmount,
            c.full_name AS customerName, c.phone AS customerPhone,
            b.plate_number AS plateNumber, b.make_model AS makeModel
     FROM invoices inv
     JOIN customers c ON c.id = inv.customer_id
     JOIN bikes b ON b.id = inv.bike_id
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
      `SELECT id, invoice_id AS invoiceId, payment_date AS date, amount, payment_method AS method, note
       FROM invoice_payments WHERE invoice_id IN (?) ORDER BY id`,
      [ids],
    );
    for (const { invoiceId, ...p } of prow) {
      if (!payments.has(invoiceId)) payments.set(invoiceId, []);
      payments.get(invoiceId)!.push(p);
    }
  }
  return rows.map((r) => ({ ...r, items: items.get(r.id) ?? [], payments: payments.get(r.id) ?? [] }));
}

// ---------------------------------------------------------------- payroll

export async function getPayroll(month: string): Promise<PayrollRow[]> {
  const rows = await query<Omit<PayrollRow, 'isPaid'> & { isPaid: number }>(
    `SELECT s.id AS staffId, s.full_name AS name, s.role, s.phone,
            s.base_salary AS baseSalary, s.overtime_rate AS overtimeRate,
            COALESCE(p.working_days, 26) AS workingDays,
            COALESCE(p.overtime_hours, 0) AS overtimeHours,
            COALESCE(p.commission_bonus, 0) AS commissionBonus,
            COALESCE(p.advances_deducted, 0) AS advances,
            ${LABOR_EARNINGS_SQL} AS laborEarnings,
            COALESCE(p.is_paid, 0) AS isPaid, p.paid_at AS paidAt
     FROM staff s
     LEFT JOIN payroll_records p ON p.staff_id = s.id AND p.payroll_month = ?
     WHERE s.is_active = 1
     ORDER BY s.id`,
    [month, month, month],
  );
  return rows.map((r) => ({ ...r, isPaid: Boolean(r.isPaid) }));
}

// ---------------------------------------------------------------- system users

export async function getSystemUsers(): Promise<SystemUser[]> {
  const rows = await query<Omit<SystemUser, 'isActive'> & { isActive: number }>(`
    SELECT id, full_name AS name, username, email, phone, role, is_active AS isActive,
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
