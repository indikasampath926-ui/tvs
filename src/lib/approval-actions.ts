// Shared (browser + server): which edits and deletes can be held for an Admin's approval, and the sections they belong to.
import type { ModuleKey } from './permissions';

export type ApprovalKind = 'edit' | 'delete';
type Entry = { module: ModuleKey; kind: ApprovalKind; label: string };

/** Key = "<actions file>.<function>". Each one, called by a non-Admin in a section that needs approval, is held instead of saved. */
export const APPROVAL_ACTIONS = {
  // Staff & Payroll
  'allowances.updateAllowanceType': { module: 'payroll', kind: 'edit', label: 'Edit allowance type' },
  'allowances.setAllowanceActive': { module: 'payroll', kind: 'edit', label: 'Turn an allowance type on / off' },
  'allowances.deleteAllowanceType': { module: 'payroll', kind: 'delete', label: 'Delete allowance type' },
  'allowances.setAllowanceAssignments': { module: 'payroll', kind: 'edit', label: 'Change who gets an allowance' },
  'allowances.deleteAllowancePayment': { module: 'payroll', kind: 'delete', label: 'Delete allowance payment' },
  'payroll.markStaffResigned': { module: 'payroll', kind: 'edit', label: 'Mark staff member resigned / active' },
  'payroll.setStaffEmployeeNo': { module: 'payroll', kind: 'edit', label: 'Change employee number' },
  'payroll.setStaffLaborPct': { module: 'payroll', kind: 'edit', label: 'Change labour share %' },
  'payroll.savePayroll': { module: 'payroll', kind: 'edit', label: 'Edit payroll (payslip)' },
  'payroll.markSalaryPaid': { module: 'payroll', kind: 'edit', label: 'Pay salary' },
  'payroll.deleteSalaryDeduction': { module: 'payroll', kind: 'delete', label: 'Delete salary deduction' },
  'payroll.deleteSalaryAdvance': { module: 'payroll', kind: 'delete', label: 'Delete salary advance' },
  'attendance.saveAttendance': { module: 'attendance', kind: 'edit', label: 'Save attendance' },
  'parts-incentive.savePartsIncentive': { module: 'parts_incentive', kind: 'edit', label: 'Edit parts incentive' },
  'parts-incentive.saveLabourIncentive': { module: 'parts_incentive', kind: 'edit', label: 'Edit labour incentive' },
  'parts-incentive.setPartLineEmployee': { module: 'parts_incentive', kind: 'edit', label: 'Change employee on a part line' },
  // Settings
  'bank-categories.updateBankCategory': { module: 'settings', kind: 'edit', label: 'Edit bank category' },
  'bank-categories.deleteBankCategory': { module: 'settings', kind: 'delete', label: 'Delete bank category' },
  'bike-models.updateBikeModel': { module: 'settings', kind: 'edit', label: 'Edit bike model' },
  'bike-models.deleteBikeModel': { module: 'settings', kind: 'delete', label: 'Delete bike model' },
  'cash-categories.updateCashCategory': { module: 'settings', kind: 'edit', label: 'Edit cash category' },
  'cash-categories.deleteCashCategory': { module: 'settings', kind: 'delete', label: 'Delete cash category' },
  'cash-categories.updateCashSubcategory': { module: 'settings', kind: 'edit', label: 'Edit cash sub category' },
  'cash-categories.deleteCashSubcategory': { module: 'settings', kind: 'delete', label: 'Delete cash sub category' },
  'service-categories.renameServiceCategory': { module: 'settings', kind: 'edit', label: 'Rename service type' },
  'service-categories.deleteServiceCategory': { module: 'settings', kind: 'delete', label: 'Delete service type' },
  'suppliers.updateSupplier': { module: 'settings', kind: 'edit', label: 'Edit supplier' },
  'suppliers.deleteSupplier': { module: 'settings', kind: 'delete', label: 'Delete supplier' },
  // Bank & Cash Ledgers
  'bank.updateBank': { module: 'bank', kind: 'edit', label: 'Edit bank' },
  'bank.deleteBank': { module: 'bank', kind: 'delete', label: 'Delete bank' },
  'bank.deleteBankTransaction': { module: 'bank', kind: 'delete', label: 'Delete Bank Ledger entry' },
  'expenses.setExpenseStatus': { module: 'cashbook', kind: 'edit', label: 'Change Cash Ledger entry status (paid / due)' },
  'expenses.deleteExpense': { module: 'cashbook', kind: 'delete', label: 'Delete Cash Ledger entry' },
  // Billing, quotations
  'billing.reverseInvoicePaymentAction': { module: 'billing', kind: 'edit', label: 'Reverse an invoice payment' },
  'billing.updateJobInvoice': { module: 'billing', kind: 'edit', label: 'Edit invoice' },
  'billing.updatePartsSale': { module: 'parts_sales', kind: 'edit', label: 'Edit parts sale bill' },
  'billing.deletePartsSale': { module: 'parts_sales', kind: 'delete', label: 'Cancel parts sale bill' },
  'quotations.updateQuotation': { module: 'quotations', kind: 'edit', label: 'Edit quotation' },
  'quotations.rejectQuotation': { module: 'quotations', kind: 'edit', label: 'Reject quotation' },
  // Customers & bikes
  'customers.updateCustomer': { module: 'customers', kind: 'edit', label: 'Edit customer' },
  'customers.updateBike': { module: 'customers', kind: 'edit', label: 'Edit bike' },
  'customers.deleteBike': { module: 'customers', kind: 'delete', label: 'Delete bike' },
  'customers.deleteCustomer': { module: 'customers', kind: 'delete', label: 'Delete customer' },
  // Stock & suppliers
  'inventory.updatePart': { module: 'inventory', kind: 'edit', label: 'Edit spare part' },
  'inventory.restockPart': { module: 'inventory', kind: 'edit', label: 'Restock spare part' },
  'inventory.deletePart': { module: 'inventory', kind: 'delete', label: 'Delete spare part' },
  'inventory.deleteParts': { module: 'inventory', kind: 'delete', label: 'Delete spare parts (several)' },
  'warranty-stock.updateWarrantyItem': { module: 'inventory', kind: 'edit', label: 'Edit warranty stock item' },
  'warranty-stock.setWarrantyItemStatus': { module: 'inventory', kind: 'edit', label: 'Fit / return a warranty stock item' },
  'warranty-stock.deleteWarrantyItem': { module: 'inventory', kind: 'delete', label: 'Delete warranty stock item' },
  'purchases.updatePurchaseInvoice': { module: 'purchases', kind: 'edit', label: 'Edit supplier invoice' },
  'purchases.deletePurchaseInvoice': { module: 'purchases', kind: 'delete', label: 'Delete supplier invoice' },
  'purchases.deleteSupplierPayment': { module: 'purchases', kind: 'delete', label: 'Delete supplier payment' },
  'purchases.setChequeStatus': { module: 'purchases', kind: 'edit', label: 'Change cheque status' },
  // Job cards
  'jobs.updateJobStatus': { module: 'jobs', kind: 'edit', label: 'Change job card status' },
  'warranty-claims.updateWarrantyClaim': { module: 'jobs', kind: 'edit', label: 'Edit warranty claim (dates, status)' },
  'warranty-claims.deleteWarrantyClaim': { module: 'jobs', kind: 'delete', label: 'Delete warranty claim' },
  'jobs.assignMechanic': { module: 'jobs', kind: 'edit', label: 'Assign mechanic' },
  'jobs.addPartToJob': { module: 'jobs', kind: 'edit', label: 'Add a part to a job card' },
  'jobs.addLaborToJob': { module: 'jobs', kind: 'edit', label: 'Add labour to a job card' },
  'jobs.saveJobItems': { module: 'jobs', kind: 'edit', label: 'Edit job card items' },
  'jobs.removeJobItem': { module: 'jobs', kind: 'edit', label: 'Remove a job card item' },
  'jobs.updateJobCard': { module: 'jobs', kind: 'edit', label: 'Edit job card' },
  'jobs.deleteJobCard': { module: 'jobs', kind: 'delete', label: 'Delete job card' },
  'parts-incentive.saveJobPartEmployees': { module: 'jobs', kind: 'edit', label: 'Set employees on job card parts' },
  'completed-job.saveCompletedJobReminder': { module: 'jobs', kind: 'edit', label: 'Set service reminder on a completed job' },
  // Service reminders
  'reminders.markReminderDone': { module: 'reminders', kind: 'edit', label: 'Mark reminder done' },
  'reminders.reopenReminder': { module: 'reminders', kind: 'edit', label: 'Reopen reminder' },
  'reminders.rescheduleReminder': { module: 'reminders', kind: 'edit', label: 'Reschedule reminder' },
  'reminders.deleteReminder': { module: 'reminders', kind: 'delete', label: 'Delete reminder' },
  'reminders.updateReminderDetails': { module: 'reminders', kind: 'edit', label: 'Edit reminder details' },
} as const satisfies Record<string, Entry>;

export type ApprovalKey = keyof typeof APPROVAL_ACTIONS;

export const isApprovalKey = (k: string): k is ApprovalKey => Object.prototype.hasOwnProperty.call(APPROVAL_ACTIONS, k);

/** Sections that have edits which can be held, in menu order. */
export const APPROVAL_MODULES: ModuleKey[] = [
  'customers',
  'jobs',
  'quotations',
  'billing',
  'parts_sales',
  'bank',
  'cashbook',
  'inventory',
  'purchases',
  'payroll',
  'attendance',
  'parts_incentive',
  'reminders',
  'settings',
];

/** Sections that need approval on a new install (day-to-day job work, attendance and reminders stay immediate). */
export const APPROVAL_DEFAULT_ON: ModuleKey[] = ['customers', 'quotations', 'billing', 'bank', 'cashbook', 'inventory', 'purchases', 'payroll', 'parts_incentive', 'settings'];

export type ChangeRequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface ChangeRequest {
  id: number;
  actionKey: string;
  module: ModuleKey;
  kind: ApprovalKind;
  label: string;
  /** Record the change is about, e.g. "Engine Oil 1L (OIL-1)". */
  subject: string | null;
  args: unknown[];
  status: ChangeRequestStatus;
  requestedById: number;
  requestedBy: string;
  requestedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  /** Message from applying it (approved), or the last error when approving failed. */
  resultMessage: string | null;
  lastError: string | null;
}
