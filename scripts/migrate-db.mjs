// Applies schema changes to an existing database WITHOUT touching data.
// Safe to run repeatedly:  npm run db:migrate
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// --env=.env.cloud loads another settings file (e.g. the cloud database) instead of .env.local
const envArg = process.argv.find((a) => a.startsWith('--env='))?.slice(6);
for (const file of envArg ? [envArg] : ['.env.local', '.env']) {
  const p = path.join(root, file);
  if (fs.existsSync(p)) {
    process.loadEnvFile(p);
    console.log(`Using settings from ${file}`);
    break;
  } else if (envArg) {
    console.error(`Settings file not found: ${file}`);
    process.exit(1);
  }
}

const { DB_HOST = 'localhost', DB_PORT = '3306', DB_USER = 'root', DB_PASSWORD = '', DB_NAME = 'tvs' } = process.env;

/**
 * Each migration runs when `needed(columnInfo)` is true.
 * columnInfo is the information_schema row for table.column, or undefined if the column is missing.
 */
const MIGRATIONS = [
  {
    // Replacement Stock part fitted on an invoice ("Warranty Parts Included", free of charge).
    name: 'warranty_stock.invoice_id',
    table: 'warranty_stock',
    column: 'invoice_id',
    needed: (col) => !col,
    // TiDB: the column, its index and its foreign key go in separate statements.
    sql: 'ALTER TABLE warranty_stock ADD COLUMN invoice_id INT NULL',
    then: [
      'ALTER TABLE warranty_stock ADD INDEX idx_warranty_stock_invoice (invoice_id)',
      'ALTER TABLE warranty_stock ADD CONSTRAINT fk_warranty_stock_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL',
    ],
  },
  {
    // Job Cards → "Warranty" status (the job waits on a warranty claim).
    name: "job_cards.status += 'Warranty'",
    table: 'job_cards',
    column: 'status',
    needed: (col) => Boolean(col) && !String(col.type).includes("'Warranty'"),
    sql: `ALTER TABLE job_cards MODIFY COLUMN status ENUM('Pending','In Progress','Waiting for Parts','Warranty','Ready for Pickup','Completed') NOT NULL DEFAULT 'Pending'`,
  },
  {
    // Salary advances paid in cash (Cash Ledger) or from a bank (Bank Ledger withdrawal). Earlier advances were all cash.
    name: 'salary_advances.pay_method',
    table: 'salary_advances',
    column: 'pay_method',
    needed: (col) => !col,
    sql: `ALTER TABLE salary_advances ADD COLUMN pay_method ENUM('Cash','Bank') NOT NULL DEFAULT 'Cash'`,
  },
  {
    // A salary advance paid from a bank: its Bank Ledger withdrawal (one entry per advance).
    name: 'bank_transactions.salary_advance_id',
    table: 'bank_transactions',
    column: 'salary_advance_id',
    needed: (col) => !col,
    sql: `ALTER TABLE bank_transactions ADD COLUMN salary_advance_id INT NULL`,
    then: `ALTER TABLE bank_transactions ADD UNIQUE INDEX uq_bank_txn_salary_advance (salary_advance_id)`,
  },
  {
    // A supplier bill paid by Bank Transfer / Cheque: its Bank Ledger withdrawal (one entry per payment).
    name: 'bank_transactions.purchase_payment_id',
    table: 'bank_transactions',
    column: 'purchase_payment_id',
    needed: (col) => !col,
    sql: `ALTER TABLE bank_transactions ADD COLUMN purchase_payment_id INT NULL`,
    then: `ALTER TABLE bank_transactions ADD UNIQUE INDEX uq_bank_txn_purchase_payment (purchase_payment_id)`,
  },
  {
    // Staff paid a monthly salary, or a daily rate × the days worked in the month (base_salary is then the daily rate).
    name: 'staff.pay_basis',
    table: 'staff',
    column: 'pay_basis',
    needed: (col) => !col,
    sql: `ALTER TABLE staff ADD COLUMN pay_basis ENUM('Monthly','Daily') NOT NULL DEFAULT 'Monthly' AFTER base_salary`,
  },
  {
    // Working days on a payslip may include a half day (Attendance: Half Day = ½) — daily-paid staff are paid per day.
    name: 'payroll_records.working_days DECIMAL(4,1)',
    table: 'payroll_records',
    column: 'working_days',
    needed: (col) => Boolean(col) && !String(col.type).toLowerCase().startsWith('decimal'),
    sql: `ALTER TABLE payroll_records MODIFY COLUMN working_days DECIMAL(4,1) NOT NULL DEFAULT 26`,
  },
  {
    // Allowances per working day: the rate × the days worked that month in Attendance.
    name: "allowance_types.calc 'daily'",
    table: 'allowance_types',
    column: 'calc',
    needed: (col) => Boolean(col) && !String(col.type).includes("'daily'"),
    sql: `ALTER TABLE allowance_types MODIFY COLUMN calc ENUM('amount','pct','daily') NOT NULL DEFAULT 'amount'`,
  },
  {
    // Manual / Discretionary allowances: no rate — an ad-hoc amount typed when it is paid.
    name: "allowance_types.calc 'manual'",
    table: 'allowance_types',
    column: 'calc',
    needed: (col) => Boolean(col) && !String(col.type).includes("'manual'"),
    sql: `ALTER TABLE allowance_types MODIFY COLUMN calc ENUM('amount','pct','daily','manual') NOT NULL DEFAULT 'amount'`,
  },
  {
    // Salary paid in cash (Cash Ledger) or from a bank (Bank Ledger withdrawal).
    name: 'payroll_records.pay_method',
    table: 'payroll_records',
    column: 'pay_method',
    needed: (col) => !col,
    sql: `ALTER TABLE payroll_records ADD COLUMN pay_method ENUM('Cash','Bank') NULL AFTER paid_at`,
    // Salaries paid before this were all cash.
    then: `UPDATE payroll_records SET pay_method = 'Cash' WHERE is_paid = 1`,
  },
  {
    name: 'payroll_records.bank_id',
    table: 'payroll_records',
    column: 'bank_id',
    needed: (col) => !col,
    sql: `ALTER TABLE payroll_records ADD COLUMN bank_id INT NULL`,
  },
  {
    // The Bank Ledger withdrawal made by a salary paid from a bank — unique, one entry per payslip.
    name: 'bank_transactions.payroll_record_id',
    table: 'bank_transactions',
    column: 'payroll_record_id',
    needed: (col) => !col,
    sql: `ALTER TABLE bank_transactions ADD COLUMN payroll_record_id INT NULL`,
    then: `ALTER TABLE bank_transactions ADD UNIQUE INDEX uq_bank_txn_payroll (payroll_record_id)`,
  },
  {
    // Invoice payments by Card / Bank Transfer into one of the shop's banks.
    name: 'invoice_payments.bank_id',
    table: 'invoice_payments',
    column: 'bank_id',
    needed: (col) => !col,
    sql: `ALTER TABLE invoice_payments ADD COLUMN bank_id INT NULL AFTER payment_method`,
  },
  {
    // The Bank Ledger deposit made by an invoice payment — unique, so a payment is never in the ledger twice.
    name: 'bank_transactions.invoice_payment_id',
    table: 'bank_transactions',
    column: 'invoice_payment_id',
    needed: (col) => !col,
    sql: `ALTER TABLE bank_transactions ADD COLUMN invoice_payment_id INT NULL`,
    then: `ALTER TABLE bank_transactions ADD UNIQUE INDEX uq_bank_txn_payment (invoice_payment_id)`,
  },
  {
    // Bank Ledger withdrawals: category from Settings → Bank Categories.
    name: 'bank_transactions.category',
    table: 'bank_transactions',
    column: 'category',
    needed: (col) => !col,
    sql: `ALTER TABLE bank_transactions ADD COLUMN category VARCHAR(60) NULL AFTER expense_id`,
  },
  {
    // Bank categories: income (deposits), expense or owner drawings (withdrawals). Drawings don't count towards profit.
    name: 'bank_withdrawal_categories.kind',
    table: 'bank_withdrawal_categories',
    column: 'kind',
    needed: (col) => !col,
    sql: `ALTER TABLE bank_withdrawal_categories ADD COLUMN kind ENUM('expense','income','drawings') NOT NULL DEFAULT 'expense' AFTER name`,
    then: `INSERT IGNORE INTO bank_withdrawal_categories (name, kind) VALUES ('Customer Payment', 'income'), ('Interest', 'income'), ('Owner Drawings', 'drawings')`,
  },
  {
    // Supplier bills: how much has been paid so far (filled from purchase_payments).
    name: 'purchase_invoices.paid_amount',
    table: 'purchase_invoices',
    column: 'paid_amount',
    needed: (col) => !col,
    sql: `ALTER TABLE purchase_invoices ADD COLUMN paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER total`,
    then: `UPDATE purchase_invoices pi SET paid_amount = (SELECT COALESCE(SUM(amount), 0) FROM purchase_payments pp WHERE pp.purchase_id = pi.id)`,
  },
  {
    name: 'users.permissions',
    table: 'users',
    column: 'permissions',
    needed: (col) => !col,
    sql: `ALTER TABLE users ADD COLUMN permissions TEXT NULL AFTER role`,
  },
  {
    name: 'service_reminders.details',
    table: 'service_reminders',
    column: 'details',
    needed: (col) => !col,
    sql: `ALTER TABLE service_reminders ADD COLUMN details TEXT NULL AFTER note`,
  },
  {
    name: 'job_cards.service_types',
    table: 'job_cards',
    column: 'service_types',
    needed: (col) => !col,
    sql: `ALTER TABLE job_cards ADD COLUMN service_types VARCHAR(255) NULL AFTER odometer_in`,
  },
  {
    name: 'bike_models.fuel_type',
    table: 'bike_models',
    column: 'fuel_type',
    needed: (col) => !col,
    sql: `ALTER TABLE bike_models ADD COLUMN fuel_type ENUM('Petrol','EV') NULL AFTER name`,
  },
  {
    name: 'bikes.fuel_type',
    table: 'bikes',
    column: 'fuel_type',
    needed: (col) => !col,
    sql: `ALTER TABLE bikes ADD COLUMN fuel_type ENUM('Petrol','EV') NULL AFTER model_year`,
  },
  {
    name: 'expenses.subcategory',
    table: 'expenses',
    column: 'subcategory',
    needed: (col) => !col,
    sql: `ALTER TABLE expenses ADD COLUMN subcategory VARCHAR(60) NULL AFTER category`,
  },
  ...['job_card_items', 'quotation_items', 'invoice_items'].map((table) => ({
    name: `${table}.discount`,
    table,
    column: 'discount',
    needed: (col) => !col,
    sql: `ALTER TABLE ${table} ADD COLUMN discount DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER unit_price`,
  })),
  {
    name: 'inventory_parts.warranty',
    table: 'inventory_parts',
    column: 'warranty',
    needed: (col) => !col,
    sql: `ALTER TABLE inventory_parts ADD COLUMN warranty VARCHAR(50) NULL AFTER min_stock_alert`,
  },
  {
    name: 'invoice_items.warranty',
    table: 'invoice_items',
    column: 'warranty',
    needed: (col) => !col,
    sql: `ALTER TABLE invoice_items ADD COLUMN warranty VARCHAR(50) NULL AFTER discount`,
  },
  {
    name: "invoices.payment_method += 'Split'",
    table: 'invoices',
    column: 'payment_method',
    needed: (col) => col && !col.type.includes("'Split'"),
    sql: `ALTER TABLE invoices MODIFY payment_method ENUM('Cash','Card','Bank Transfer','Credit','Split') NOT NULL`,
  },
  {
    // Quotations can be made before the bike is known.
    name: 'quotations.bike_id nullable',
    table: 'quotations',
    column: 'bike_id',
    needed: (col) => col && col.nullable === 'NO',
    sql: `ALTER TABLE quotations MODIFY bike_id INT NULL`,
  },
  {
    // Quotations can be made for people who aren't registered customers.
    name: 'quotations.customer_id nullable',
    table: 'quotations',
    column: 'customer_id',
    needed: (col) => col && col.nullable === 'NO',
    sql: `ALTER TABLE quotations MODIFY customer_id INT NULL`,
  },
  // Parts Sales: counter sales of spare parts — no bike, customer optional (walk-in name/phone typed instead).
  ...['customer_id', 'bike_id'].map((column) => ({
    name: `invoices.${column} nullable`,
    table: 'invoices',
    column,
    needed: (col) => col && col.nullable === 'NO',
    sql: `ALTER TABLE invoices MODIFY ${column} INT NULL`,
  })),
  ...[
    ['guest_name', 'VARCHAR(120) NULL AFTER bike_id'],
    ['guest_phone', 'VARCHAR(20) NULL AFTER guest_name'],
    ['is_parts_sale', 'TINYINT(1) NOT NULL DEFAULT 0 AFTER guest_phone'],
    // Odometer reading at which the bike is due for its next service (printed on the bill).
    ['next_service_km', 'INT NULL AFTER is_parts_sale'],
    // Who took the money for a parts sale (printed on the receipt).
    ['cashier_name', 'VARCHAR(80) NULL AFTER next_service_km'],
  ].map(([column, def]) => ({
    name: `invoices.${column}`,
    table: 'invoices',
    column,
    needed: (col) => !col,
    sql: `ALTER TABLE invoices ADD COLUMN ${column} ${def}`,
  })),
  {
    // Fixed share (%) of a job's labour charge for this mechanic; NULL = typed per invoice.
    name: 'staff.labor_share_pct',
    table: 'staff',
    column: 'labor_share_pct',
    needed: (col) => !col,
    sql: `ALTER TABLE staff ADD COLUMN labor_share_pct DECIMAL(5,2) NULL AFTER overtime_rate`,
  },
  {
    // Employee number for staff (optional, unique).
    name: 'staff.employee_no',
    table: 'staff',
    column: 'employee_no',
    needed: (col) => !col,
    sql: `ALTER TABLE staff ADD COLUMN employee_no VARCHAR(20) NULL AFTER id`,
    then: `ALTER TABLE staff ADD UNIQUE INDEX uq_staff_employee_no (employee_no)`,
  },
  {
    // The invoice that set a service reminder, so it can be edited later on a Completed job.
    name: 'service_reminders.invoice_id',
    table: 'service_reminders',
    column: 'invoice_id',
    needed: (col) => !col,
    sql: `ALTER TABLE service_reminders ADD COLUMN invoice_id INT NULL AFTER bike_id`,
    then: `ALTER TABLE service_reminders ADD INDEX idx_reminder_invoice (invoice_id)`,
  },
  {
    // Unregistered No. for bikes without a number plate yet (kept after the plate arrives, still searchable).
    name: 'bikes.temp_number',
    table: 'bikes',
    column: 'temp_number',
    needed: (col) => !col,
    sql: `ALTER TABLE bikes ADD COLUMN temp_number VARCHAR(25) NULL AFTER plate_number`,
  },
  // Supplier invoices laid out like the supplier's bill: credit period, delivery date, CO no, line discounts.
  // cheque_status: Upcoming Cheques — Pending until the cheque has cleared, then Done.
  ...[
    ['purchase_invoices', 'cheque_status', "ENUM('Pending','Done') NOT NULL DEFAULT 'Pending' AFTER cheque_bank"],
    ['purchase_payments', 'cheque_status', "ENUM('Pending','Done') NOT NULL DEFAULT 'Pending' AFTER cheque_no"],
    ['purchase_invoices', 'credit_days', 'INT NULL AFTER bill_date'],
    ['purchase_invoices', 'delivery_date', 'DATE NULL AFTER credit_days'],
    ['purchase_invoices', 'order_no', 'VARCHAR(50) NULL AFTER delivery_date'],
    ['purchase_invoice_items', 'discount', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER unit_cost'],
  ].map(([table, column, def]) => ({
    name: `${table}.${column}`,
    table,
    column,
    needed: (col) => !col,
    sql: `ALTER TABLE ${table} ADD COLUMN ${column} ${def}`,
  })),
  {
    // Petty Cash Book: what kind of cash movement (Expense, Bank Deposit, Cash In, ...).
    name: 'expenses.category',
    table: 'expenses',
    column: 'category',
    needed: (col) => !col,
    sql: `ALTER TABLE expenses ADD COLUMN category VARCHAR(40) NOT NULL DEFAULT 'Expense' AFTER exp_date`,
  },
  // Labour lines record which staff member did the work, so it can be added to their payroll.
  ...['job_card_items', 'quotation_items', 'invoice_items'].map((table) => ({
    name: `${table}.staff_id`,
    table,
    column: 'staff_id',
    needed: (col) => !col,
    sql: `ALTER TABLE ${table} ADD COLUMN staff_id INT NULL AFTER part_id`,
  })),
  // Details typed on the quotation form (kept even when linked to a registered customer/bike).
  ...[
    ['guest_name', 'VARCHAR(120) NULL AFTER bike_id'],
    ['guest_phone', 'VARCHAR(20) NULL AFTER guest_name'],
    ['guest_plate', 'VARCHAR(25) NULL AFTER guest_phone'],
    ['guest_model', 'VARCHAR(100) NULL AFTER guest_plate'],
  ].map(([column, def]) => ({
    name: `quotations.${column}`,
    table: 'quotations',
    column,
    needed: (col) => !col,
    sql: `ALTER TABLE quotations ADD COLUMN ${column} ${def}`,
  })),
];

/** Tables added after the first release (CREATE TABLE IF NOT EXISTS — safe to repeat). */
const NEW_TABLES = {
  // Staff & Payroll → Payroll Settings: allowance types (Rs. per month or % of basic) with a default rate.
  allowance_types: `CREATE TABLE IF NOT EXISTS allowance_types (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(60) NOT NULL UNIQUE,
  calc         ENUM('amount','pct','daily','manual') NOT NULL DEFAULT 'amount',   -- amount: Rs. / month; pct: % of basic; daily: Rs. / working day; manual: amount typed when paid
  default_rate DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  is_active    TINYINT(1) NOT NULL DEFAULT 1,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB`,
  // Staff & Payroll → Allowances: which employees get which allowance (NULL rate = the default).
  staff_allowances: `CREATE TABLE IF NOT EXISTS staff_allowances (
  staff_id     INT NOT NULL,
  allowance_id INT NOT NULL,
  rate         DECIMAL(12,2) NULL,                 -- this employee's own rate (same unit as the type); NULL = the default rate
  PRIMARY KEY (staff_id, allowance_id),
  INDEX idx_staff_allowance_type (allowance_id)
) ENGINE=InnoDB`,
  // Allowances paid out on their own, posted to the Cash / Bank Ledger under "Allowances".
  allowance_payments: `CREATE TABLE IF NOT EXISTS allowance_payments (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  staff_id     INT NOT NULL,
  allowance_id INT NOT NULL,
  pay_month    CHAR(7) NOT NULL,                   -- the payroll month it belongs to (YYYY-MM); deducted from that month's salary
  pay_date     DATE NOT NULL,
  amount       DECIMAL(12,2) NOT NULL,
  method       ENUM('Cash','Bank') NOT NULL,
  bank_id      INT NULL,
  expense_id   INT NULL,                           -- Cash: its Cash Ledger line (category Allowances)
  bank_txn_id  INT NULL,                           -- Bank: its Bank Ledger withdrawal (category Allowances)
  note         VARCHAR(150) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_allowance_pay_month (staff_id, pay_month),
  UNIQUE KEY uq_allowance_pay_expense (expense_id),
  UNIQUE KEY uq_allowance_pay_bank (bank_txn_id)
) ENGINE=InnoDB`,
  // A staff member's allowance amounts for a month (changed from the default, or as paid).
  payroll_allowances: `CREATE TABLE IF NOT EXISTS payroll_allowances (
  staff_id       INT NOT NULL,
  payroll_month  CHAR(7) NOT NULL,
  allowance_id   INT NOT NULL,
  amount         DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (staff_id, payroll_month, allowance_id),
  INDEX idx_payroll_allowance_type (allowance_id)
) ENGINE=InnoDB`,
  // Bank Ledger: bank accounts and their transactions (cash deposits come from the Cash Ledger).
  banks: `CREATE TABLE IF NOT EXISTS banks (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    name            VARCHAR(80) NOT NULL,
    account_no      VARCHAR(40) NULL,
    branch          VARCHAR(80) NULL,
    opening_balance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    is_active       TINYINT(1) NOT NULL DEFAULT 1,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  bank_transactions: `CREATE TABLE IF NOT EXISTS bank_transactions (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    bank_id     INT NOT NULL,
    txn_date    DATE NOT NULL,
    txn_type    ENUM('Cash Deposit','Deposit','Withdrawal') NOT NULL,
    amount      DECIMAL(12,2) NOT NULL,
    description VARCHAR(200) NOT NULL,
    expense_id  INT NULL,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_bank_txn (bank_id, txn_date),
    INDEX idx_bank_txn_expense (expense_id),
    CONSTRAINT fk_bank_txn_bank FOREIGN KEY (bank_id) REFERENCES banks(id)
  ) ENGINE=InnoDB`,
  // Settings → Bank Categories: income (deposits), expense or owner drawings (withdrawals).
  bank_withdrawal_categories: `CREATE TABLE IF NOT EXISTS bank_withdrawal_categories (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(60) NOT NULL UNIQUE,
    kind       ENUM('expense','income','drawings') NOT NULL DEFAULT 'expense',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  // Parts incentive per staff member and month (% of net income on parts they sold, or a fixed amount).
  parts_incentives: `CREATE TABLE IF NOT EXISTS parts_incentives (
    staff_id        INT NOT NULL,
    incentive_month CHAR(7) NOT NULL,
    mode            ENUM('pct','amount') NOT NULL,
    value           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (staff_id, incentive_month)
  ) ENGINE=InnoDB`,
  // Labour charges incentive per mechanic and month (% of the labour charges credited to them, or a fixed amount).
  labour_incentives: `CREATE TABLE IF NOT EXISTS labour_incentives (
    staff_id        INT NOT NULL,
    incentive_month CHAR(7) NOT NULL,
    mode            ENUM('pct','amount') NOT NULL,
    value           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (staff_id, incentive_month)
  ) ENGINE=InnoDB`,
  // Every Employee No. ever given out, so a number is never reused (resigned staff, changed numbers).
  employee_numbers: `CREATE TABLE IF NOT EXISTS employee_numbers (
    employee_no VARCHAR(20) PRIMARY KEY,
    staff_id    INT NOT NULL,
    assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_employee_numbers_staff (staff_id)
  ) ENGINE=InnoDB`,
  users: `CREATE TABLE IF NOT EXISTS users (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    full_name     VARCHAR(120) NOT NULL,
    username      VARCHAR(50)  NOT NULL UNIQUE,
    email         VARCHAR(120) NULL,
    phone         VARCHAR(20)  NULL,
    role          ENUM('Admin','Manager','Cashier','Mechanic') NOT NULL DEFAULT 'Cashier',
    password_hash VARCHAR(255) NOT NULL,
    is_active     TINYINT(1) NOT NULL DEFAULT 1,
    last_login_at DATETIME NULL,
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  // Settings → Service Categories: quick picks for a job card's description.
  // Settings → Suppliers (who spare parts are bought from).
  suppliers: `CREATE TABLE IF NOT EXISTS suppliers (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(120) NOT NULL UNIQUE,
    phone      VARCHAR(20) NULL,
    address    VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  // Supplier invoices (spare-part purchases). Credit/cheque ones show in the Cash Book until Done.
  purchase_invoices: `CREATE TABLE IF NOT EXISTS purchase_invoices (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    supplier_id  INT NOT NULL,
    bill_no      VARCHAR(50) NULL,
    bill_date    DATE NOT NULL,
    total        DECIMAL(12,2) NOT NULL,
    payment_type ENUM('Cash','Credit','Cheque') NOT NULL,
    due_date     DATE NULL,
    cheque_no    VARCHAR(50) NULL,
    cheque_bank  VARCHAR(80) NULL,
    status       ENUM('Pending','In Progress','Done') NOT NULL DEFAULT 'Pending',
    paid_date    DATE NULL,
    note         VARCHAR(255) NULL,
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_purchase_status (status, due_date),
    CONSTRAINT fk_purchase_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
  ) ENGINE=InnoDB`,
  purchase_invoice_items: `CREATE TABLE IF NOT EXISTS purchase_invoice_items (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    purchase_id INT NOT NULL,
    part_id     INT NULL,
    description VARCHAR(150) NOT NULL,
    quantity    INT NOT NULL,
    unit_cost   DECIMAL(12,2) NOT NULL,
    CONSTRAINT fk_pitems_purchase FOREIGN KEY (purchase_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
    CONSTRAINT fk_pitems_part FOREIGN KEY (part_id) REFERENCES inventory_parts(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,
  // Payments made on supplier bills (part payments allowed). Only Cash payments move the Cashbook.
  purchase_payments: `CREATE TABLE IF NOT EXISTS purchase_payments (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    purchase_id INT NOT NULL,
    pay_date    DATE NOT NULL,
    amount      DECIMAL(12,2) NOT NULL,
    method      ENUM('Cash','Bank Transfer','Cheque') NOT NULL,
    cheque_no   VARCHAR(50) NULL,
    note        VARCHAR(255) NULL,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_pp_date (method, pay_date),
    CONSTRAINT fk_pp_purchase FOREIGN KEY (purchase_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Settings → Cash Categories: the kinds of Petty Cash Book entry (direction, expense or not, can be due).
  cash_categories: `CREATE TABLE IF NOT EXISTS cash_categories (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(40) NOT NULL UNIQUE,
    flow       ENUM('in','out') NOT NULL DEFAULT 'out',
    is_expense TINYINT(1) NOT NULL DEFAULT 0,
    can_be_due TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  // Settings → Cash Categories: sub categories under a category (e.g. Expense → Electricity).
  cash_subcategories: `CREATE TABLE IF NOT EXISTS cash_subcategories (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    name        VARCHAR(60) NOT NULL,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_cash_sub (category_id, name),
    CONSTRAINT fk_cash_sub_category FOREIGN KEY (category_id) REFERENCES cash_categories(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Bike Registration: the Make & Model dropdown (new models are added with the "New" button).
  bike_models: `CREATE TABLE IF NOT EXISTS bike_models (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(100) NOT NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  // Cash Book: daily expenses — paid in cash now, or due to be paid later.
  expenses: `CREATE TABLE IF NOT EXISTS expenses (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    exp_date    DATE NOT NULL,
    description VARCHAR(200) NOT NULL,
    amount      DECIMAL(12,2) NOT NULL,
    pay_type    ENUM('Cash','Due') NOT NULL,
    due_date    DATE NULL,
    status      ENUM('Pending','In Progress','Done') NOT NULL DEFAULT 'Done',
    paid_date   DATE NULL,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_expenses_date (exp_date),
    INDEX idx_expenses_status (pay_type, status)
  ) ENGINE=InnoDB`,
  // Salary advances, recorded date-wise; a month's advances are deducted in that month's payroll.
  salary_advances: `CREATE TABLE IF NOT EXISTS salary_advances (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    staff_id   INT NOT NULL,
    adv_date   DATE NOT NULL,
    amount     DECIMAL(12,2) NOT NULL,
    note       VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_advances_staff_date (staff_id, adv_date),
    CONSTRAINT fk_advances_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Staff attendance: one row per staff member per day.
  staff_attendance: `CREATE TABLE IF NOT EXISTS staff_attendance (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    staff_id   INT NOT NULL,
    att_date   DATE NOT NULL,
    status     ENUM('Present','Half Day','Absent','Leave') NOT NULL,
    check_in   TIME NULL,
    check_out  TIME NULL,
    note       VARCHAR(255) NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_attendance_staff_day (staff_id, att_date),
    INDEX idx_attendance_date (att_date),
    CONSTRAINT fk_attendance_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Staff & Payroll → Advances & Deductions: amounts taken off a staff member's pay (fine, damage, loan recovery …).
  salary_deductions: `CREATE TABLE IF NOT EXISTS salary_deductions (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    staff_id   INT NOT NULL,
    ded_date   DATE NOT NULL,
    amount     DECIMAL(12,2) NOT NULL,
    reason     VARCHAR(150) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_deductions_staff_date (staff_id, ded_date),
    CONSTRAINT fk_deductions_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Service reminders: "bring the bike in for service on this date" — shown under the 🔔 when due.
  service_reminders: `CREATE TABLE IF NOT EXISTS service_reminders (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    bike_id       INT NOT NULL,
    reminder_date DATE NOT NULL,
    note          VARCHAR(255) NULL,
    status        ENUM('Pending','Done') NOT NULL DEFAULT 'Pending',
    done_at       DATETIME NULL,
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_reminder_due (status, reminder_date),
    CONSTRAINT fk_reminders_bike FOREIGN KEY (bike_id) REFERENCES bikes(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Approvals: sections whose Staff edits wait for an Admin (Approvals page), and the held changes.
  approval_settings: `CREATE TABLE IF NOT EXISTS approval_settings (
    module_key VARCHAR(40) PRIMARY KEY,
    enabled    TINYINT(1) NOT NULL DEFAULT 1,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  change_requests: `CREATE TABLE IF NOT EXISTS change_requests (
    id                INT AUTO_INCREMENT PRIMARY KEY,
    action_key        VARCHAR(80)  NOT NULL,
    module_key        VARCHAR(40)  NOT NULL,
    kind              ENUM('edit','delete') NOT NULL,
    label             VARCHAR(120) NOT NULL,
    subject           VARCHAR(255) NULL,
    args              JSON NOT NULL,
    status            ENUM('Pending','Approved','Rejected','Cancelled') NOT NULL DEFAULT 'Pending',
    requested_by_id   INT NOT NULL,
    requested_by_name VARCHAR(100) NOT NULL,
    requested_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_by_name  VARCHAR(100) NULL,
    reviewed_at       DATETIME NULL,
    review_note       VARCHAR(255) NULL,
    result_message    VARCHAR(500) NULL,
    last_error        VARCHAR(500) NULL,
    INDEX idx_change_requests_status (status, requested_at),
    INDEX idx_change_requests_user (requested_by_id, status)
  ) ENGINE=InnoDB`,
  // Spare Parts → every CSV / Excel import (price list update) and the reference images attached to it.
  price_list_imports: `CREATE TABLE IF NOT EXISTS price_list_imports (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    file_name    VARCHAR(200) NOT NULL,
    columns_text VARCHAR(255) NOT NULL DEFAULT '',
    note         VARCHAR(255) NULL,
    rows_added   INT NOT NULL DEFAULT 0,
    rows_updated INT NOT NULL DEFAULT 0,
    status       ENUM('In progress','Done','Incomplete') NOT NULL DEFAULT 'In progress',
    imported_by  VARCHAR(100) NOT NULL,
    imported_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  price_list_images: `CREATE TABLE IF NOT EXISTS price_list_images (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    import_id  INT NOT NULL,
    file_name  VARCHAR(200) NOT NULL,
    mime       VARCHAR(40)  NOT NULL,
    size_bytes INT NOT NULL,
    data       MEDIUMBLOB   NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_price_list_images_import (import_id),
    CONSTRAINT fk_price_list_images_import FOREIGN KEY (import_id) REFERENCES price_list_imports(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Settings → Business Profile: the shop details on invoices and quotations (one row, id = 1).
  business_profile: `CREATE TABLE IF NOT EXISTS business_profile (
    id         TINYINT PRIMARY KEY,
    name       VARCHAR(120) NOT NULL,
    address    VARCHAR(255) NOT NULL DEFAULT '',
    phone      VARCHAR(60)  NOT NULL DEFAULT '',
    email      VARCHAR(120) NULL,
    logo            MEDIUMBLOB NULL,
    logo_mime       VARCHAR(20) NULL,
    logo_name       VARCHAR(200) NULL,
    logo_updated_at DATETIME NULL,
    updated_by VARCHAR(100) NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
  // Job Cards → Warranty Claims: a job card moved to "Warranty" opens a claim (Bike No, warranty no, Send / Complete / Return dates).
  warranty_claims: `CREATE TABLE IF NOT EXISTS warranty_claims (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    claim_number  VARCHAR(25)  NOT NULL UNIQUE,          -- WC-0001
    job_card_id   INT NOT NULL,                          -- the job card moved to "Warranty"
    bike_id       INT NOT NULL,
    plate_number  VARCHAR(25)  NOT NULL,                 -- Bike No as captured when the claim was opened
    warranty_no   VARCHAR(60)  NULL,                     -- manufacturer / dealer warranty (claim) number
    fault         VARCHAR(255) NULL,
    supplier_id   INT NULL,                              -- where the claim / replacement order goes
    status        ENUM('Open','Sent','Completed','Returned','Rejected') NOT NULL DEFAULT 'Open',
    send_date     DATE NULL,                             -- claim (and faulty part) sent to the supplier / manufacturer
    complete_date DATE NULL,                             -- claim completed: replacement approved / received
    return_date   DATE NULL,                             -- bike returned to the customer — claim closed
    created_by    VARCHAR(100) NOT NULL,
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_warranty_claims_status (status),
    INDEX idx_warranty_claims_job (job_card_id),
    CONSTRAINT fk_warranty_claims_job FOREIGN KEY (job_card_id) REFERENCES job_cards(id),
    CONSTRAINT fk_warranty_claims_bike FOREIGN KEY (bike_id) REFERENCES bikes(id),
    CONSTRAINT fk_warranty_claims_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,
  // Staff remarks on how a warranty claim is being resolved.
  warranty_claim_remarks: `CREATE TABLE IF NOT EXISTS warranty_claim_remarks (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    claim_id   INT NOT NULL,
    remark     VARCHAR(500) NOT NULL,
    created_by VARCHAR(100) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_warranty_claim_remarks_claim (claim_id),
    CONSTRAINT fk_warranty_claim_remarks_claim FOREIGN KEY (claim_id) REFERENCES warranty_claims(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  // Spare Parts → Replacement Stock: warranty replacement parts (ordered by a claim, or received for a bike's claim). Kept apart from
  // retail stock — never sold, never in retail lists — and linked to the claim, bike and job card.
  warranty_stock: `CREATE TABLE IF NOT EXISTS warranty_stock (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    ref_number    VARCHAR(25)  NOT NULL UNIQUE,          -- WR-0001
    claim_id      INT NULL,                              -- the warranty claim that ordered it (NULL = received without a claim)
    bike_id       INT NOT NULL,                          -- the bike the warranty claim is for
    job_card_id   INT NULL,                              -- job card the claim came from / the part was fitted on
    part_id       INT NULL,                              -- catalog part (for its SKU / name only — retail stock_qty is never touched)
    sku           VARCHAR(40)  NOT NULL,
    part_name     VARCHAR(150) NOT NULL,
    qty           INT NOT NULL,
    claim_no      VARCHAR(60)  NULL,                     -- manufacturer / dealer warranty claim number
    fault         VARCHAR(255) NULL,
    supplier_id   INT NULL,
    ordered_date  DATE NULL,                             -- replacement ordered (from the claim)
    received_date DATE NULL,                             -- arrived: routed into Replacement Stock
    status        ENUM('Ordered','In Stock','Fitted','Returned') NOT NULL DEFAULT 'In Stock',
    closed_date   DATE NULL,                             -- fitted on / returned on
    invoice_id    INT NULL,                              -- invoice it was fitted on (shown free of charge as "Warranty Replacement")
    note          VARCHAR(255) NULL,
    created_by    VARCHAR(100) NOT NULL,
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_warranty_stock_status (status, received_date),
    INDEX idx_warranty_stock_bike (bike_id),
    INDEX idx_warranty_stock_claim (claim_id),
    INDEX idx_warranty_stock_invoice (invoice_id),
    CONSTRAINT fk_warranty_stock_claim FOREIGN KEY (claim_id) REFERENCES warranty_claims(id) ON DELETE SET NULL,
    CONSTRAINT fk_warranty_stock_bike FOREIGN KEY (bike_id) REFERENCES bikes(id),
    CONSTRAINT fk_warranty_stock_job FOREIGN KEY (job_card_id) REFERENCES job_cards(id) ON DELETE SET NULL,
    CONSTRAINT fk_warranty_stock_part FOREIGN KEY (part_id) REFERENCES inventory_parts(id) ON DELETE SET NULL,
    CONSTRAINT fk_warranty_stock_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
    CONSTRAINT fk_warranty_stock_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,
  service_categories: `CREATE TABLE IF NOT EXISTS service_categories (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(100) NOT NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,
};

/** Starter rows inserted once, right after the table is first created. */
const NEW_TABLE_SEEDS = {
  // Sections that need approval to start with (job cards, attendance and reminders stay immediate).
  approval_settings: `INSERT IGNORE INTO approval_settings (module_key, enabled) VALUES
    ('customers', 1), ('quotations', 1), ('billing', 1), ('bank', 1), ('cashbook', 1), ('inventory', 1), ('purchases', 1), ('payroll', 1), ('parts_incentive', 1), ('settings', 1), ('jobs', 0), ('attendance', 0), ('reminders', 0)`,
  // Until now every allowance went to every active staff member: keep that by assigning them all.
  staff_allowances: `INSERT IGNORE INTO staff_allowances (staff_id, allowance_id)
    SELECT s.id, t.id FROM staff s CROSS JOIN allowance_types t WHERE s.is_active = 1`,
  bank_withdrawal_categories: `INSERT INTO bank_withdrawal_categories (name, kind) VALUES ('Bank Charges', 'expense'), ('Supplier Payment', 'expense'), ('Other', 'expense'), ('Customer Payment', 'income'), ('Interest', 'income'), ('Owner Drawings', 'drawings')`,
  employee_numbers: `INSERT IGNORE INTO employee_numbers (employee_no, staff_id) SELECT employee_no, id FROM staff WHERE employee_no IS NOT NULL`,
  // Bills already paid: cash bills on their date; settled credit bills as cash (as the Cashbook counted them); cheque bills by cheque.
  purchase_payments: `INSERT INTO purchase_payments (purchase_id, pay_date, amount, method, cheque_no, note)
    SELECT id, IF(payment_type = 'Cash', bill_date, COALESCE(paid_date, bill_date)), total,
           IF(payment_type = 'Cheque', 'Cheque', 'Cash'), cheque_no, 'Recorded from earlier status'
    FROM purchase_invoices WHERE payment_type = 'Cash' OR status = 'Done'`,
  // Start the list with every model already saved on a bike.
  bike_models: `INSERT IGNORE INTO bike_models (name)
    SELECT DISTINCT TRIM(make_model) FROM bikes WHERE make_model IS NOT NULL AND TRIM(make_model) <> ''`,
  cash_categories: `INSERT INTO cash_categories (name, flow, is_expense, can_be_due) VALUES
    ('Expense', 'out', 1, 1), ('Bank Deposit', 'out', 0, 0), ('Supplier Payment', 'out', 0, 1),
    ('Cash In / Top-up', 'in', 0, 0), ('Cash Handover', 'out', 0, 0), ('Other', 'out', 0, 1)`,
  service_categories: `INSERT INTO service_categories (name) VALUES
    ('Full Service'), ('Oil Change'), ('Brake Service'), ('Chain & Sprocket'), ('Tyre / Tube Repair'),
    ('Electrical / Wiring'), ('Battery Check'), ('Carburetor / Injector Cleaning'), ('Engine Repair'), ('Clutch Adjustment')`,
};

/**
 * Migrate one database. DB_NAMES (comma-separated, e.g. "motocare_demo,motocare_rsmmotors") migrates every database listed, on the same
 * server and login — the local app and the deployed site run the same code, so their databases must have the same tables. Without it: DB_NAME.
 */
async function migrate(DB_NAME) {
  console.log(`\n=== ${DB_NAME} ===`);
  const conn = await mysql.createConnection({ host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD,
    ...(process.env.DB_SSL === 'true' ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : {}), database: DB_NAME });
  try {
    for (const [table, sql] of Object.entries(NEW_TABLES)) {
      const [rows] = await conn.query('SELECT 1 FROM information_schema.tables WHERE table_schema = ? AND table_name = ?', [DB_NAME, table]);
      if (rows.length) {
        console.log(`• table ${table} — already exists`);
      } else {
        await conn.query(sql);
        console.log(`✔ Created table ${table}`);
        if (NEW_TABLE_SEEDS[table]) {
          await conn.query(NEW_TABLE_SEEDS[table]);
          console.log(`✔ Added starter rows to ${table}`);
        }
      }
    }
    for (const m of MIGRATIONS) {
      const [rows] = await conn.query(
        'SELECT column_type AS type, is_nullable AS nullable FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?',
        [DB_NAME, m.table, m.column],
      );
      if (m.needed(rows[0])) {
        await conn.query(m.sql);
        for (const sql of [m.then ?? []].flat()) await conn.query(sql);
        console.log(`✔ Applied ${m.name}`);
      } else {
        console.log(`• ${m.name} — already applied`);
      }
    }
  } catch (err) {
    console.error('✖ Migration failed:', err.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
}

const targets = (process.env.DB_NAMES || DB_NAME).split(',').map((d) => d.trim()).filter(Boolean);
for (const db of targets) await migrate(db);
if (targets.length > 1) console.log(`\nMigrated ${targets.length} databases: ${targets.join(', ')}`);
