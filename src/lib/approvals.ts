// Server-only: holding Staff edits for an Admin's approval.
import { execute, query } from './db';
import { getSessionUser } from './session';
import { approvalRun } from './approval-context';
import { APPROVAL_ACTIONS, type ApprovalKey } from './approval-actions';
import type { ModuleKey } from './permissions';

/** Sections whose edits need approval (one row per section; none = no approval anywhere). */
export async function approvalModules(): Promise<Set<ModuleKey>> {
  const rows = await query<{ m: ModuleKey }>('SELECT module_key AS m FROM approval_settings WHERE enabled = 1');
  return new Set(rows.map((r) => r.m));
}

/** "Record" each held change is about — first argument is its id. Best effort; the values are shown anyway. */
const SUBJECT_SQL: Partial<Record<ApprovalKey, string>> = {
  'inventory.updatePart': "SELECT CONCAT(part_name, ' (', sku, ')') AS s FROM inventory_parts WHERE id = ?",
  'inventory.restockPart': "SELECT CONCAT(part_name, ' (', sku, ')') AS s FROM inventory_parts WHERE id = ?",
  'inventory.deletePart': "SELECT CONCAT(part_name, ' (', sku, ')') AS s FROM inventory_parts WHERE id = ?",
  'warranty-stock.updateWarrantyItem': "SELECT CONCAT(w.ref_number, ' — ', w.part_name, ' (', b.plate_number, ')') AS s FROM warranty_stock w JOIN bikes b ON b.id = w.bike_id WHERE w.id = ?",
  'warranty-stock.setWarrantyItemStatus': "SELECT CONCAT(w.ref_number, ' — ', w.part_name, ' (', b.plate_number, ')') AS s FROM warranty_stock w JOIN bikes b ON b.id = w.bike_id WHERE w.id = ?",
  'warranty-stock.deleteWarrantyItem': "SELECT CONCAT(w.ref_number, ' — ', w.part_name, ' (', b.plate_number, ')') AS s FROM warranty_stock w JOIN bikes b ON b.id = w.bike_id WHERE w.id = ?",
  'customers.updateCustomer': "SELECT CONCAT(full_name, ' — ', phone) AS s FROM customers WHERE id = ?",
  'customers.deleteCustomer': "SELECT CONCAT(full_name, ' — ', phone) AS s FROM customers WHERE id = ?",
  'customers.updateBike': "SELECT CONCAT(plate_number, ' ', COALESCE(make_model, '')) AS s FROM bikes WHERE id = ?",
  'customers.deleteBike': "SELECT CONCAT(plate_number, ' ', COALESCE(make_model, '')) AS s FROM bikes WHERE id = ?",
  'suppliers.updateSupplier': 'SELECT name AS s FROM suppliers WHERE id = ?',
  'suppliers.deleteSupplier': 'SELECT name AS s FROM suppliers WHERE id = ?',
  'bank.updateBank': 'SELECT name AS s FROM banks WHERE id = ?',
  'bank.deleteBank': 'SELECT name AS s FROM banks WHERE id = ?',
  'bank.deleteBankTransaction':
    "SELECT CONCAT(b.name, ' — ', t.txn_type, ' Rs. ', FORMAT(t.amount, 2), ' on ', t.txn_date) AS s FROM bank_transactions t JOIN banks b ON b.id = t.bank_id WHERE t.id = ?",
  'expenses.deleteExpense': "SELECT CONCAT(category, ' Rs. ', FORMAT(amount, 2), ' on ', exp_date, ' — ', COALESCE(description, '')) AS s FROM expenses WHERE id = ?",
  'expenses.setExpenseStatus': "SELECT CONCAT(category, ' Rs. ', FORMAT(amount, 2), ' on ', exp_date) AS s FROM expenses WHERE id = ?",
  'purchases.updatePurchaseInvoice': "SELECT CONCAT(s.name, ' — bill ', COALESCE(pi.bill_no, pi.id)) AS s FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id WHERE pi.id = ?",
  'purchases.deletePurchaseInvoice': "SELECT CONCAT(s.name, ' — bill ', COALESCE(pi.bill_no, pi.id)) AS s FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id WHERE pi.id = ?",
  'jobs.updateJobCard': "SELECT CONCAT('Job card ', job_number) AS s FROM job_cards WHERE id = ?",
  'jobs.deleteJobCard': "SELECT CONCAT('Job card ', job_number) AS s FROM job_cards WHERE id = ?",
  'jobs.updateJobStatus': "SELECT CONCAT('Job card ', job_number) AS s FROM job_cards WHERE id = ?",
  'warranty-claims.updateWarrantyClaim': "SELECT CONCAT(claim_number, ' — ', plate_number) AS s FROM warranty_claims WHERE id = ?",
  'warranty-claims.deleteWarrantyClaim': "SELECT CONCAT(claim_number, ' — ', plate_number) AS s FROM warranty_claims WHERE id = ?",
  'quotations.updateQuotation': "SELECT CONCAT('Quotation ', quote_number) AS s FROM quotations WHERE id = ?",
  'quotations.rejectQuotation': "SELECT CONCAT('Quotation ', quote_number) AS s FROM quotations WHERE id = ?",
  'billing.updateJobInvoice': "SELECT CONCAT('Invoice ', invoice_number) AS s FROM invoices WHERE id = ?",
  'billing.updatePartsSale': "SELECT CONCAT('Bill ', invoice_number) AS s FROM invoices WHERE id = ?",
  'billing.deletePartsSale': "SELECT CONCAT('Bill ', invoice_number) AS s FROM invoices WHERE id = ?",
  'payroll.markStaffResigned': 'SELECT full_name AS s FROM staff WHERE id = ?',
  'payroll.setStaffEmployeeNo': 'SELECT full_name AS s FROM staff WHERE id = ?',
  'payroll.setStaffLaborPct': 'SELECT full_name AS s FROM staff WHERE id = ?',
  'payroll.savePayroll': 'SELECT full_name AS s FROM staff WHERE id = ?',
  'payroll.markSalaryPaid': 'SELECT full_name AS s FROM staff WHERE id = ?',
};

async function subjectOf(key: ApprovalKey, args: unknown[]): Promise<string | null> {
  // Several parts at once: how many, and the first few part numbers.
  if (key === 'inventory.deleteParts' && Array.isArray(args[0])) {
    const ids = args[0].filter((v): v is number => typeof v === 'number');
    if (!ids.length) return null;
    try {
      const rows = await query<{ sku: string }>('SELECT sku FROM inventory_parts WHERE id IN (?) LIMIT 8', [ids]);
      return `${ids.length} parts: ${rows.map((r) => r.sku).join(', ')}${ids.length > rows.length ? ' …' : ''}`.slice(0, 255);
    } catch {
      return `${ids.length} parts`;
    }
  }
  const sql = SUBJECT_SQL[key];
  if (!sql || typeof args[0] !== 'number') return null;
  try {
    const [r] = await query<{ s: string | null }>(sql, [args[0]]);
    return r?.s ? String(r.s).slice(0, 255) : null;
  } catch {
    return null; // a missing column or table only loses the label
  }
}

/**
 * Call at the start of an edit / delete action, after its privilege check. For a non-Admin in a section that needs approval
 * the change is saved as a pending request and the message to show is returned — the action must then return it without
 * saving anything. Returns null when the action should go ahead: Admin, section not under approval, or an approval running it.
 */
export async function holdForApproval(key: ApprovalKey, args: unknown[]): Promise<string | null> {
  if (approvalRun.getStore()) return null;
  const user = await getSessionUser();
  if (!user || user.role === 'Admin') return null;
  const entry = APPROVAL_ACTIONS[key];
  if (!(await approvalModules()).has(entry.module)) return null;

  const json = JSON.stringify(args ?? []);
  const [same] = await query<{ id: number }>(
    "SELECT id FROM change_requests WHERE status = 'Pending' AND requested_by_id = ? AND action_key = ? AND args = CAST(? AS JSON) LIMIT 1",
    [user.id, key, json],
  );
  if (same) return `This change is already waiting for an Admin's approval (request #${same.id}).`;

  const subject = await subjectOf(key, args);
  const res = await execute(
    `INSERT INTO change_requests (action_key, module_key, kind, label, subject, args, requested_by_id, requested_by_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [key, entry.module, entry.kind, entry.label, subject, json, user.id, user.name],
  );
  return `Sent to an Admin for approval (request #${res.insertId}): ${entry.label}${subject ? ` — ${subject}` : ''}. It is saved once approved — see Approvals.`;
}
