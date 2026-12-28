export const JOB_STATUSES = ['Pending', 'In Progress', 'Waiting for Parts', 'Warranty', 'Ready for Pickup', 'Completed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Ways money is actually received. */
export const SETTLEMENT_METHODS = ['Cash', 'Card', 'Bank Transfer'] as const;
export type SettlementMethod = (typeof SETTLEMENT_METHODS)[number];

/** Invoice-level summary: one method, 'Split' (several, fully paid) or 'Credit' (balance left). */
export const PAYMENT_METHODS = [...SETTLEMENT_METHODS, 'Credit', 'Split'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** One part of a (possibly split) payment. */
export interface PaymentLine {
  method: SettlementMethod;
  amount: number;
  /** Card / Bank Transfer: the shop bank it was paid into — also recorded in the Bank Ledger. */
  bankId?: number | null;
}

/** Methods whose money lands in one of the shop's banks. */
export const BANKED_METHODS: readonly SettlementMethod[] = ['Card', 'Bank Transfer'];

/** Suggestions for the warranty field (free text is also allowed). */

export const PART_CATEGORIES = [
  'Engine Oil',
  'Brakes',
  'Transmission',
  'Filters',
  'Ignition',
  'Electrical',
  'Suspension',
  'Tyres',
  'Body Parts',
  'Other',
] as const;

export const ACTIVITY_MODULES = ['Customers', 'Job Cards', 'Quotations', 'Billing & Credit', 'Inventory', 'Payroll', 'Settings'] as const;

/** Designations offered when adding workshop staff (Payroll → Add Mechanic / Staff). */
export const STAFF_DESIGNATIONS = [
  {
    group: 'Workshop',
    options: [
      'Senior Mechanic',
      'Mechanic',
      'Junior Technician',
      'Trainee Mechanic',
      'Engine & Electrical Specialist',
      'Body & Paint Technician',
      'Tyre & Wheel Technician',
    ],
  },
  { group: 'Service', options: ['Service Advisor', 'Service Wash Attendant'] },
  { group: 'Office', options: ['Workshop Manager', 'Cashier', 'Store Keeper / Parts Clerk'] },
] as const;

export const USER_ROLES = ['Admin', 'Manager', 'Cashier', 'Mechanic'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  Admin: 'Full access, including settings and system users',
  Manager: 'Workshop, billing, inventory and payroll',
  Cashier: 'Billing, invoices and credit payments',
  Mechanic: 'Job cards and workshop floor',
};

export interface SystemUser {
  id: number;
  name: string;
  username: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  /** Own privileges as JSON (null = the role's defaults). */
  permissions: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

export interface LineItem {
  id?: number;
  type: 'part' | 'labor';
  partId: number | null;
  /** Labour lines: the staff member credited in payroll. Part lines: the employee (by Employee No.) who handled the item. */
  staffId?: number | null;
  name: string;
  qty: number;
  unitPrice: number;
  /** Per-line discount in LKR (deducted from qty × unitPrice). */
  discount?: number;
  /** Part warranty as printed on the invoice, e.g. "6 months". */
  warranty?: string | null;
}

export interface Customer {
  id: number;
  code: string;
  name: string;
  phone: string;
  nic: string | null;
  address: string | null;
  createdAt: string;
}

/** Bike type of a model (Settings → Bike Models). */
export type FuelType = 'Petrol' | 'EV';

export interface Bike {
  id: number;
  customerId: number;
  /** Registration plate; a bike without one is saved as "UNREG <tempNumber>". */
  plateNumber: string;
  /** Unregistered No. (chassis / temporary no.) — kept after the plate arrives. */
  tempNumber: string | null;
  makeModel: string;
  chassisNo: string | null;
  engineNo: string | null;
  year: string | null;
  /** Petrol or electric bike (not set on older bikes). */
  fuelType: FuelType | null;
  mileage: number;
}

/** Settings → Service Types: quick picks for a job card description. */
export interface ServiceCategory {
  id: number;
  name: string;
}

export interface Staff {
  id: number;
  /** Employee number (optional). */
  employeeNo: string | null;
  name: string;
  role: string;
  phone: string | null;
  /** Monthly salary, or the daily rate when payBasis is Daily. */
  baseSalary: number;
  payBasis: 'Monthly' | 'Daily';
  overtimeRate: number;
  /** Fixed share (%) of a job's labour charge; null = typed on each invoice. */
  laborPct: number | null;
}

export interface Part {
  id: number;
  sku: string;
  name: string;
  category: string;
  costPrice: number;
  sellingPrice: number;
  stock: number;
  minStock: number;
  warranty: string | null;
}

export interface JobCard {
  id: number;
  jobNumber: string;
  customerId: number;
  bikeId: number;
  mechanicId: number | null;
  /** Selected service types ("Full Service, Oil Change"), if any. */
  serviceTypes: string | null;
  reportedIssues: string;
  odometerIn: number;
  status: JobStatus;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  plateNumber: string;
  makeModel: string;
  mechanicName: string | null;
  invoiceNumber: string | null;
  quoteNumber: string | null;
  suggestedDiscount: number;
  items: LineItem[];
}

export interface Quotation {
  id: number;
  quoteNumber: string;
  /** null when the quotation isn't linked to a registered customer. */
  customerId: number | null;
  /** null when the quotation was made without a bike. */
  bikeId: number | null;
  date: string;
  validUntil: string;
  discount: number;
  status: 'Pending' | 'Converted' | 'Rejected';
  notes: string | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
  plateNumber: string;
  makeModel: string;
  items: LineItem[];
}

export interface Payment {
  id: number;
  date: string;
  amount: number;
  method: SettlementMethod;
  note: string | null;
  /** Bank it was paid into (Card / Bank Transfer), also in the Bank Ledger. */
  bankId: number | null;
  bankName: string | null;
}

export interface Invoice {
  id: number;
  invoiceNumber: string;
  jobCardId: number | null;
  jobNumber: string | null;
  /** null for a walk-in parts sale. */
  customerId: number | null;
  /** null for a parts sale (no bike). */
  bikeId: number | null;
  /** Counter sale of spare parts (Parts Sales page). */
  isPartsSale: boolean;
  /** Odometer reading (km) for the next service, if given when invoicing. */
  nextServiceKm: number | null;
  /** Who took the money (parts sales). */
  cashierName: string | null;
  date: string;
  dueDate: string;
  paymentMethod: PaymentMethod;
  status: 'Paid' | 'Partial Credit' | 'Unpaid Credit';
  subtotal: number;
  discount: number;
  totalAmount: number;
  paidAmount: number;
  customerName: string;
  customerPhone: string;
  plateNumber: string;
  makeModel: string;
  items: LineItem[];
  payments: Payment[];
  /** Replacement Stock parts fitted on this bill — printed free of charge as "Warranty Replacement". */
  warrantyParts: InvoiceWarrantyPart[];
}

/** A warranty replacement part included on an invoice (taken out of Replacement Stock, never charged). */
export interface InvoiceWarrantyPart {
  id: number;
  refNumber: string;
  partId: number | null;
  sku: string;
  partName: string;
  qty: number;
  claimNumber: string | null;
  warrantyNo: string | null;
}

export const ATTENDANCE_STATUSES = ['Present', 'Half Day', 'Absent', 'Leave'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** One staff member's attendance for a day (status null = not marked yet). */
export interface AttendanceRow {
  staffId: number;
  name: string;
  role: string;
  status: AttendanceStatus | null;
  checkIn: string | null;
  checkOut: string | null;
  note: string | null;
}

/** Attendance totals for a staff member over a month. */
export interface AttendanceSummary {
  staffId: number;
  name: string;
  present: number;
  halfDay: number;
  absent: number;
  leave: number;
  /** Present + ½ × Half Day. */
  daysWorked: number;
  /** Each marked day of the month (1–31) → its status. */
  days: Record<number, AttendanceStatus>;
}

/** A deduction from a staff member's pay on a date (fine, damage, loan recovery …) — taken off that month's net pay. */
export interface SalaryDeduction {
  id: number;
  staffId: number;
  date: string;
  amount: number;
  reason: string;
}

/** Staff & Payroll → Advances & Deductions page data. */
export interface AdvancesPageData {
  month: string;
  staff: { id: number; name: string; employeeNo: string | null; salaryPaid: boolean }[];
  advances: SalaryAdvance[];
  deductions: SalaryDeduction[];
}

/** A salary advance given on a date (deducted in that month's payroll). */
export interface SalaryAdvance {
  id: number;
  staffId: number;
  date: string;
  amount: number;
  note: string | null;
  /** Paid from: Cash (Cash Ledger) or Bank (a Bank Ledger withdrawal from bankName). */
  method: SalaryPayMethod;
  bankName: string | null;
}

export type IncentiveMode = 'pct' | 'amount';

/** One staff member's parts sales in a month (part lines on invoices entered with their Employee No.). */
export interface PartsIncentiveRow {
  staffId: number;
  employeeNo: string | null;
  name: string;
  role: string;
  active: boolean;
  partsQty: number;
  /** Sum of the part lines after line discounts. */
  revenue: number;
  /** Cost of those parts (current cost price). */
  cost: number;
  /** Incentive setting for the month; null = not set. */
  mode: IncentiveMode | null;
  value: number;
}

/** A part line sold by a staff member (shown in the Parts Details popup). */
export interface PartsIncentiveLine {
  /** invoice_items.id */
  lineId: number;
  staffId: number;
  invoiceId: number;
  invoiceNumber: string;
  date: string;
  customerName: string;
  partName: string;
  qty: number;
  unitPrice: number;
  discount: number;
  amount: number;
  cost: number;
}

/** One mechanic's labour charges in a month (labour lines credited to them on invoices and on job cards not invoiced yet). */
export interface LabourIncentiveRow {
  staffId: number;
  employeeNo: string | null;
  name: string;
  role: string;
  active: boolean;
  /** Job cards / invoices their labour lines are on. */
  jobs: number;
  /** Sum of the labour lines after line discounts. */
  charges: number;
  /** Incentive setting for the month; null = not set. */
  mode: IncentiveMode | null;
  value: number;
}

/** A labour line credited to a mechanic (shown in the Labour Details popup). */
export interface LabourIncentiveLine {
  /** 'inv' = invoice_items line (invoiced), 'job' = job_card_items line (job card not invoiced yet). */
  source: 'inv' | 'job';
  lineId: number;
  staffId: number;
  invoiceId: number | null;
  invoiceNumber: string | null;
  jobNumber: string | null;
  date: string;
  customerName: string;
  plate: string | null;
  description: string;
  qty: number;
  unitPrice: number;
  discount: number;
  amount: number;
}

/** A bank account in the Bank Ledger; balance = opening balance + money in − money out. */
export interface Bank {
  id: number;
  name: string;
  accountNo: string | null;
  branch: string | null;
  openingBalance: number;
  /** Balance today: entries dated after today (post-dated cheques) are left out. */
  balance: number;
  /** Withdrawals dated after today — post-dated cheques still to come out of the bank. */
  postDated: number;
  txnCount: number;
}

export type BankTxnType = 'Cash Deposit' | 'Deposit' | 'Withdrawal';

export interface BankTransaction {
  id: number;
  bankId: number;
  date: string;
  type: BankTxnType;
  amount: number;
  description: string;
  /** Cash Ledger line made with a Cash Deposit. */
  expenseId: number | null;
  /** Category from Settings → Bank Categories (deposits: income; withdrawals: expense or drawings). */
  category: string | null;
  /** That category's kind (null when uncategorised). */
  categoryKind: BankCategoryKind | null;
  /** A customer's invoice payment into this bank (made from the invoice; deleting it reverses that payment). */
  invoicePaymentId: number | null;
  invoiceNumber: string | null;
  /** A salary paid from this bank (deleting it marks the salary unpaid again). */
  payrollRecordId: number | null;
  /** An allowance paid from this bank (Staff & Payroll → Allowances). */
  allowancePaymentId: number | null;
  /** A supplier bill paid from this bank by Bank Transfer / Cheque (deleting it removes that payment from the bill). */
  purchasePaymentId: number | null;
  /** Supplier payments: the supplier and bill it was paid on (supplier sub-ledger). */
  supplierId: number | null;
  supplierName: string | null;
  billNo: string | null;
  /** A salary advance paid from this bank (deleting it removes the advance — no longer deducted from the salary). */
  salaryAdvanceId: number | null;
}

/** income = deposits that are earnings; expense = withdrawals that are costs; drawings = the owner taking money out (not a cost). */
export const BANK_CATEGORY_KINDS = ['income', 'expense', 'drawings'] as const;
export type BankCategoryKind = (typeof BANK_CATEGORY_KINDS)[number];
export const BANK_CATEGORY_KIND_LABELS: Record<BankCategoryKind, string> = { income: 'Income', expense: 'Expense', drawings: 'Owner Drawings' };
/** Income and expenses count towards net profit; owner drawings don't. */
export const affectsProfit = (kind: BankCategoryKind) => kind !== 'drawings';
/** Deposits take income categories; withdrawals take expense or drawings categories. */
export const kindFitsType = (kind: BankCategoryKind, type: BankTxnType) =>
  type === 'Deposit' ? kind === 'income' : type === 'Withdrawal' ? kind !== 'income' : false;

export interface BankCategory {
  id: number;
  name: string;
  kind: BankCategoryKind;
  /** Bank Ledger entries filed under it. */
  used: number;
}

/**
 * Profit figures from Bank Ledger entries: income (income-category deposits) minus expenses (expense-category withdrawals).
 * Owner drawings, cash deposits (the shop's own cash moving) and uncategorised entries are left out.
 */
export function bankProfit(txns: Pick<BankTransaction, 'amount' | 'categoryKind' | 'type'>[]) {
  let income = 0;
  let expenses = 0;
  let drawings = 0;
  for (const t of txns) {
    if (!t.categoryKind || !kindFitsType(t.categoryKind, t.type)) continue;
    if (t.categoryKind === 'income') income += t.amount;
    else if (t.categoryKind === 'expense') expenses += t.amount;
    else drawings += t.amount;
  }
  const r = (v: number) => Math.round(v * 100) / 100;
  return { income: r(income), expenses: r(expenses), drawings: r(drawings), netProfit: r(income - expenses) };
}

export interface PayrollRow {
  staffId: number;
  /** Employee number (optional). */
  employeeNo: string | null;
  name: string;
  role: string;
  /** Fixed share (%) of a job's labour charge; null = typed on each invoice. */
  laborPct: number | null;
  phone: string | null;
  /** The month's basic pay: the monthly salary, or the daily rate × workingDays. */
  baseSalary: number;
  payBasis: 'Monthly' | 'Daily';
  /** The staff member's salary as set: Rs per month, or Rs per day (Daily). */
  rate: number;
  overtimeRate: number;
  /** Days worked in the month (halves allowed): typed on the payslip, else from Attendance, else 26. */
  workingDays: number;
  overtimeHours: number;
  commissionBonus: number;
  /** Labour Earned on the payslip: the Labour Charges Incentive entry for the month if made, else laborCharges. */
  laborEarnings: number;
  /** System figure: labour charges credited to this staff member (invoices + job cards not invoiced yet). */
  laborCharges: number;
  /** Labour Charges Incentive entry for the month (Rs. amount or %); null = none, the charges are used. */
  laborMode: IncentiveMode | null;
  /** Parts-sale units / sales this person rang up as cashier in the month (matched by name). */
  partsSold: number;
  partsSales: number;
  /** Total (LKR) of those parts sales. */
  partsSalesValue: number;
  /** Total advances for the month (typedAdvance + dated advances). */
  advances: number;
  /** Amount typed on the payslip before date-wise advances existed. */
  typedAdvance: number;
  /** Deductions for the month (Advances & Deductions tab) — taken off the net pay. */
  deductions: number;
  isPaid: boolean;
  paidAt: string | null;
  /** Allowances for the month (the types assigned to this person; once paid, the amounts paid). */
  allowances: PayrollAllowance[];
  allowanceTotal: number;
  /** Allowances already paid out separately this month (Allowances → Pay) — deducted from the salary. */
  allowancesPaid: number;
  /** How the salary was paid: Cash (Cash Ledger) or Bank (Bank Ledger withdrawal from bankName). */
  payMethod: SalaryPayMethod | null;
  bankName: string | null;
}

/**
 * amount: Rs. per month • pct: % of the basic salary •
 * daily: Rs. per working day — × the days worked that month from Attendance (Present = 1, Half Day = ½; Absent / Leave = 0) •
 * manual: Manual / Discretionary — no rate; nothing accrues, the amount is typed when it is paid (ad-hoc).
 */
export type AllowanceCalc = 'amount' | 'pct' | 'daily' | 'manual';
export type SalaryPayMethod = 'Cash' | 'Bank';

/** Staff & Payroll → Allowances: an allowance type with its default rate. */
export interface AllowanceType {
  id: number;
  name: string;
  calc: AllowanceCalc;
  /** Rs. per month (amount) or % of basic salary (pct). */
  defaultRate: number;
  isActive: boolean;
  /** Payslips that have an amount stored for it (paid, or changed from the default) + payments made. */
  used: number;
  /** Active employees it is assigned to. */
  assigned: number;
}

/** An allowance type assigned to an employee; rate null = the type's default rate. */
export interface AllowanceAssignment {
  staffId: number;
  allowanceId: number;
  rate: number | null;
}

/** An allowance paid out on its own (Cash → Cash Ledger, Bank → Bank Ledger; category "Allowances"). */
export interface AllowancePayment {
  id: number;
  staffId: number;
  staffName: string;
  allowanceId: number;
  allowanceName: string;
  /** Payroll month it belongs to (YYYY-MM). */
  month: string;
  date: string;
  amount: number;
  method: SalaryPayMethod;
  bankName: string | null;
  note: string | null;
}

/** Staff & Payroll → Allowances page data. */
export interface AllowancesPageData {
  month: string;
  types: AllowanceType[];
  staff: { id: number; name: string; employeeNo: string | null; role: string; baseSalary: number }[];
  assignments: AllowanceAssignment[];
  /** Each employee's allowances for the month (amount, paid separately) and whether that month's salary is paid. */
  rows: { staffId: number; salaryPaid: boolean; allowances: PayrollAllowance[] }[];
  payments: AllowancePayment[];
}

/**
 * Ledger category of allowance payments (Cash Ledger line / Bank Ledger withdrawal). Only made through a payment linked
 * to an employee's payroll month — the plain category is not offered on the ledger entry forms.
 */
export const ALLOWANCES_CATEGORY = 'Allowances';
/** Bank Ledger category of a salary advance paid from a bank — only saved through the advance form, linked to the employee's payroll. */
export const SALARY_ADVANCE_CATEGORY = 'Salary Advance';

/** An employee offered in the Cash / Bank Ledger "Salary Advance" form, for the month of the payment date. */
export interface AdvanceStaffOption {
  id: number;
  name: string;
  employeeNo: string | null;
  /** That month's salary is already paid — no more advances for it. */
  salaryPaid: boolean;
  /** Advances already given for that month. */
  advanced: number;
}

/**
 * Cash / Bank Ledger → pay a staff allowance: an employee whose salary for the month is not paid yet, with each allowance
 * still (partly) due. What is paid is linked to that month's payslip and deducted from the salary.
 */
export interface AllowanceDueEmployee {
  staffId: number;
  name: string;
  employeeNo: string | null;
  /** days: per-working-day allowances — the days worked it was counted for; null for the other types. */
  /** manual: a Manual / Discretionary allowance — any amount may be paid (nothing is due in advance). */
  allowances: { allowanceId: number; name: string; amount: number; paid: number; due: number; days: number | null; manual: boolean }[];
}

/** One allowance on one staff member's pay for a month. */
export interface PayrollAllowance {
  allowanceId: number;
  name: string;
  amount: number;
  /** What the default rate (or their own rate) gives this staff member (the amount differs when changed on the payslip). */
  defaultAmount: number;
  /** Already paid out separately this month (Allowances → Pay). */
  paid: number;
  /** Per-working-day allowances: the days worked it was counted for (from Attendance); null for the other types. */
  days: number | null;
  /** Manual / Discretionary: nothing accrues — the amount is what was paid for it this month. */
  manual: boolean;
}

export interface ActivityLog {
  id: number;
  module: string;
  action: string;
  user: string;
  timestamp: string;
}

export interface NavCounts {
  activeJobs: number;
  creditInvoices: number;
  lowStock: number;
  /** Pending service reminders whose date is today or earlier. */
  dueReminders: number;
  /** Changes waiting for approval: all of them for an Admin, the user's own for everyone else. */
  pendingApprovals: number;
}

/** A "bring the bike in for service on this date" reminder. */
export interface ServiceReminder {
  id: number;
  bikeId: number;
  customerId: number;
  reminderDate: string;
  note: string | null;
  /** Follow-up details added on the Service Reminders page. */
  details: string | null;
  status: 'Pending' | 'Done';
  doneAt: string | null;
  plateNumber: string;
  makeModel: string;
  mileage: number;
  customerName: string;
  customerPhone: string;
}

// ---------------------------------------------------------------- suppliers, purchases & cash book

/** Settings → Suppliers. */
export interface Supplier {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
}

/** Progress of a payment the workshop still has to make (due expense, supplier credit/cheque). */
export const PAY_STATUSES = ['Pending', 'In Progress', 'Done'] as const;
export type PayStatus = (typeof PAY_STATUSES)[number];

export const PURCHASE_PAY_TYPES = ['Cash', 'Credit', 'Cheque'] as const;
export type PurchasePayType = (typeof PURCHASE_PAY_TYPES)[number];

export interface PurchaseItem {
  partId: number | null;
  name: string;
  qty: number;
  /** Unit price on the supplier bill. */
  unitCost: number;
  /** Line discount (LKR); value = qty × unitCost − discount. */
  discount: number;
}

/** A supplier's invoice for spare parts bought (stock was added when it was saved). */
/** How a supplier bill was paid. Only Cash moves the Cash Ledger. */
export type SupplierPayMethod = 'Cash' | 'Bank Transfer' | 'Cheque';

export interface SupplierPayment {
  id: number;
  date: string;
  amount: number;
  method: SupplierPayMethod;
  chequeNo: string | null;
  /** Cheque payments: Pending until the cheque has cleared. */
  chequeStatus: ChequeStatus;
  note: string | null;
  /** Bank Transfer / Cheque: the bank it was paid from (its Bank Ledger withdrawal); null for cash and older payments. */
  bankName: string | null;
}

/** Upcoming Cheques: has the cheque cleared at the bank yet? */
export type ChequeStatus = 'Pending' | 'Done';

export interface PurchaseInvoice {
  id: number;
  supplierId: number;
  supplierName: string;
  supplierPhone: string | null;
  billNo: string | null;
  billDate: string;
  /** Credit period in days (due date = bill date + this). */
  creditDays: number | null;
  deliveryDate: string | null;
  /** CO no on the supplier bill. */
  orderNo: string | null;
  total: number;
  /** Paid so far (all payments). Balance = total − paidAmount. */
  paidAmount: number;
  payments: SupplierPayment[];
  paymentType: PurchasePayType;
  /** Credit: date to pay by. Cheque: the date on the cheque. */
  dueDate: string | null;
  chequeNo: string | null;
  chequeBank: string | null;
  /** Cheque bills: Pending until the cheque has cleared. */
  chequeStatus: ChequeStatus;
  status: PayStatus;
  paidDate: string | null;
  note: string | null;
  /** When the bill was entered (YYYY-MM-DD HH:MM:SS, Sri Lanka time) — shown as the Bill Time. */
  createdAt: string;
  items: PurchaseItem[];
}

/** Cash Ledger entry: cash in or out (by category), paid now or due later. */
export interface Expense {
  id: number;
  date: string;
  /** Expense, Bank Deposit, Supplier Payment, Cash In / Top-up, Other. */
  category: string;
  /** Optional sub category (Settings → Cash Categories). */
  subcategory: string | null;
  description: string;
  amount: number;
  payType: 'Cash' | 'Due';
  dueDate: string | null;
  status: PayStatus;
  paidDate: string | null;
}

// ---------------------------------------------------------------- reports

export interface SalesReport {
  from: string;
  to: string;
  bills: number;
  jobBills: number;
  partsSaleBills: number;
  /** Net total of all bills (after every discount). */
  totalSales: number;
  /** Parts and labour after their line discounts (before the bill discount). */
  partsValue: number;
  laborValue: number;
  lineDiscounts: number;
  billDiscounts: number;
  /** Money actually received in the period (any bill), by method. */
  received: { method: string; amount: number }[];
  receivedTotal: number;
  /** Still unpaid today on the bills issued in the period. */
  creditOutstanding: number;
  days: { date: string; bills: number; sales: number; received: number }[];
  list: { id: number; number: string; date: string; customer: string; kind: 'Job' | 'Parts sale'; total: number; paid: number; status: string }[];
}

/** Settings → Cash Categories: a kind of Cash Ledger entry. */
export interface CashCategory {
  id: number;
  name: string;
  /** 'in' = cash coming into the cash ledger; 'out' = cash taken out. */
  flow: 'in' | 'out';
  /** Counted in the Expenses card / totals. */
  isExpense: boolean;
  /** May be saved as a Due Payment (pay later). */
  canBeDue: boolean;
  /** Sub categories under it, e.g. Expense → Electricity. */
  subcategories: { id: number; name: string }[];
}

/** The category with this name; unknown names (e.g. a deleted category) count as plain cash out. */
export function findCashCategory(list: CashCategory[], name: string): CashCategory {
  return list.find((c) => c.name === name) ?? { id: 0, name, flow: 'out', isExpense: false, canBeDue: false, subcategories: [] };
}
