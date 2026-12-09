// Category-wise reports (Reports menu). Server-side only.
import { query } from './db';

export const REPORT_KINDS = ['sales', 'expenses', 'parts', 'purchases', 'labour'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** A report grouped by category: one summary row per group, plus detail rows that belong to a group. */
export interface CategoryReport {
  kind: Exclude<ReportKind, 'sales'>;
  title: string;
  from: string;
  to: string;
  /** Heading of the group column, e.g. "Category", "Supplier", "Mechanic". */
  groupLabel: string;
  /** Column names for the numbers (amount is always shown; qty / amount2 only when labelled). */
  qtyLabel?: string;
  amountLabel: string;
  amount2Label?: string;
  groups: { name: string; count: number; qty: number; amount: number; amount2: number }[];
  rows: { group: string; date?: string; ref?: string; label: string; qty: number; amount: number; amount2: number }[];
}

const n = (v: unknown) => Number(v) || 0;

/** Build the summary groups from the detail rows (count = rows in the group). */
function groupRows(rows: CategoryReport['rows']): CategoryReport['groups'] {
  const map = new Map<string, CategoryReport['groups'][number]>();
  for (const r of rows) {
    const g = map.get(r.group) ?? { name: r.group, count: 0, qty: 0, amount: 0, amount2: 0 };
    g.count += 1;
    g.qty += r.qty;
    g.amount += r.amount;
    g.amount2 += r.amount2;
    map.set(r.group, g);
  }
  return [...map.values()].sort((a, b) => b.amount + b.amount2 - (a.amount + a.amount2));
}

/** Cash Ledger entries by category (cash out / cash in), dated in the range. */
async function expensesReport(from: string, to: string): Promise<CategoryReport> {
  const list = await query<{
    date: string;
    category: string;
    subcategory: string | null;
    description: string;
    amount: number;
    flow: string | null;
    payType: string;
    status: string;
  }>(
    `SELECT e.exp_date AS date, e.category, e.subcategory, e.description, e.amount, cc.flow, e.pay_type AS payType, e.status
     FROM expenses e LEFT JOIN cash_categories cc ON cc.name = e.category
     WHERE e.exp_date BETWEEN ? AND ? ORDER BY e.exp_date, e.id`,
    [from, to],
  );
  const rows = list.map((e) => {
    const isIn = e.flow === 'in';
    return {
      group: e.subcategory ? `${e.category} › ${e.subcategory}` : e.category,
      date: e.date,
      ref: e.payType === 'Due' ? `Due • ${e.status}` : undefined,
      label: e.description,
      qty: 0,
      amount: isIn ? 0 : n(e.amount),
      amount2: isIn ? n(e.amount) : 0,
    };
  });
  return {
    kind: 'expenses',
    title: 'Cash Ledger by Category',
    from,
    to,
    groupLabel: 'Category',
    amountLabel: 'Cash Out',
    amount2Label: 'Cash In',
    groups: groupRows(rows),
    rows,
  };
}

/** Spare parts sold on invoices (job cards + parts sales), by part category, one row per part. */
async function partsReport(from: string, to: string): Promise<CategoryReport> {
  const list = await query<{ category: string; name: string; sku: string | null; qty: number; sales: number; cost: number }>(
    `SELECT COALESCE(p.category, 'Removed part') AS category, ii.description AS name, p.sku,
            SUM(ii.quantity) AS qty,
            SUM(GREATEST(ii.quantity * ii.unit_price - ii.discount, 0)) AS sales,
            SUM(ii.quantity * COALESCE(p.cost_price, 0)) AS cost
     FROM invoice_items ii
     JOIN invoices i ON i.id = ii.invoice_id
     LEFT JOIN inventory_parts p ON p.id = ii.part_id
     WHERE ii.item_type = 'part' AND i.invoice_date BETWEEN ? AND ?
     GROUP BY COALESCE(p.category, 'Removed part'), ii.description, p.sku
     ORDER BY sales DESC`,
    [from, to],
  );
  const rows = list.map((p) => ({ group: p.category, ref: p.sku ?? undefined, label: p.name, qty: n(p.qty), amount: n(p.sales), amount2: n(p.cost) }));
  const groups = groupRows(rows);
  return {
    kind: 'parts',
    title: 'Parts Sold by Category',
    from,
    to,
    groupLabel: 'Part Category',
    qtyLabel: 'Qty',
    amountLabel: 'Sales',
    amount2Label: 'Est. Cost',
    groups,
    rows,
  };
}

/** Supplier invoices by supplier (purchased total and what is still unpaid). */
async function purchasesReport(from: string, to: string): Promise<CategoryReport> {
  const list = await query<{ supplier: string; date: string; billNo: string | null; paymentType: string; status: string; total: number; qty: number }>(
    `SELECT s.name AS supplier, pi.bill_date AS date, pi.bill_no AS billNo, pi.payment_type AS paymentType, pi.status, pi.total,
            (SELECT COALESCE(SUM(quantity), 0) FROM purchase_invoice_items WHERE purchase_id = pi.id) AS qty
     FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id
     WHERE pi.bill_date BETWEEN ? AND ? ORDER BY pi.bill_date, pi.id`,
    [from, to],
  );
  const rows = list.map((p) => ({
    group: p.supplier,
    date: p.date,
    ref: `${p.paymentType}${p.paymentType !== 'Cash' ? ` • ${p.status}` : ''}`,
    label: p.billNo ? `Invoice #${p.billNo}` : 'Invoice',
    qty: n(p.qty),
    amount: n(p.total),
    amount2: p.paymentType !== 'Cash' && p.status !== 'Done' ? n(p.total) : 0,
  }));
  return {
    kind: 'purchases',
    title: 'Supplier Purchases by Supplier',
    from,
    to,
    groupLabel: 'Supplier',
    qtyLabel: 'Parts',
    amountLabel: 'Purchased',
    amount2Label: 'Unpaid',
    groups: groupRows(rows),
    rows,
  };
}

/** Labour charged on invoices, by mechanic (each line credited to a staff member; older lines → job's mechanic). */
async function labourReport(from: string, to: string): Promise<CategoryReport> {
  const list = await query<{ mechanic: string | null; date: string; invoice: string; job: string | null; amount: number }>(
    `SELECT COALESCE(s.full_name, sj.full_name) AS mechanic, i.invoice_date AS date, i.invoice_number AS invoice, j.job_number AS job,
            GREATEST(ii.quantity * ii.unit_price - ii.discount, 0) AS amount
     FROM invoice_items ii
     JOIN invoices i ON i.id = ii.invoice_id
     LEFT JOIN job_cards j ON j.id = i.job_card_id
     LEFT JOIN staff s ON s.id = ii.staff_id
     LEFT JOIN staff sj ON sj.id = j.mechanic_id AND ii.staff_id IS NULL
     WHERE ii.item_type = 'labor' AND i.invoice_date BETWEEN ? AND ?
     ORDER BY i.invoice_date, i.id`,
    [from, to],
  );
  const rows = list.map((l) => ({
    group: l.mechanic ?? 'Not assigned',
    date: l.date,
    ref: l.job ?? undefined,
    label: l.invoice,
    qty: 0,
    amount: n(l.amount),
    amount2: 0,
  }));
  return { kind: 'labour', title: 'Labour by Mechanic', from, to, groupLabel: 'Mechanic', amountLabel: 'Labour', groups: groupRows(rows), rows };
}

export async function getCategoryReport(kind: Exclude<ReportKind, 'sales'>, from: string, to: string): Promise<CategoryReport> {
  if (kind === 'expenses') return expensesReport(from, to);
  if (kind === 'parts') return partsReport(from, to);
  if (kind === 'purchases') return purchasesReport(from, to);
  return labourReport(from, to);
}
