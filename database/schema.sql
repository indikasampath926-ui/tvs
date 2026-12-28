-- MotoCare Pro — MySQL 8.0 schema
-- WARNING: running this file DROPS and recreates every table.

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS warranty_stock;
DROP TABLE IF EXISTS warranty_claim_remarks;
DROP TABLE IF EXISTS warranty_claims;
DROP TABLE IF EXISTS business_profile;
DROP TABLE IF EXISTS price_list_images;
DROP TABLE IF EXISTS price_list_imports;
DROP TABLE IF EXISTS change_requests;
DROP TABLE IF EXISTS approval_settings;
DROP TABLE IF EXISTS bank_transactions;
DROP TABLE IF EXISTS payroll_allowances;
DROP TABLE IF EXISTS allowance_payments;
DROP TABLE IF EXISTS staff_allowances;
DROP TABLE IF EXISTS allowance_types;
DROP TABLE IF EXISTS bank_withdrawal_categories;
DROP TABLE IF EXISTS banks;
DROP TABLE IF EXISTS expenses;
DROP TABLE IF EXISTS cash_categories;
DROP TABLE IF EXISTS purchase_invoice_items;
DROP TABLE IF EXISTS purchase_invoices;
DROP TABLE IF EXISTS suppliers;
DROP TABLE IF EXISTS salary_deductions;
DROP TABLE IF EXISTS salary_advances;
DROP TABLE IF EXISTS staff_attendance;
DROP TABLE IF EXISTS employee_numbers;
DROP TABLE IF EXISTS parts_incentives;
DROP TABLE IF EXISTS labour_incentives;
DROP TABLE IF EXISTS service_reminders;
DROP TABLE IF EXISTS service_categories;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS activity_logs;
DROP TABLE IF EXISTS payroll_records;
DROP TABLE IF EXISTS invoice_payments;
DROP TABLE IF EXISTS invoice_items;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS quotation_items;
DROP TABLE IF EXISTS quotations;
DROP TABLE IF EXISTS job_card_items;
DROP TABLE IF EXISTS job_cards;
DROP TABLE IF EXISTS inventory_parts;
DROP TABLE IF EXISTS staff;
DROP TABLE IF EXISTS bikes;
DROP TABLE IF EXISTS customers;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE customers (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  customer_code VARCHAR(20)  NOT NULL UNIQUE,          -- CUST-1001
  full_name     VARCHAR(120) NOT NULL,
  phone         VARCHAR(20)  NOT NULL,
  nic_number    VARCHAR(20),
  address       VARCHAR(255),
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_customers_phone (phone)
) ENGINE=InnoDB;

CREATE TABLE bikes (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  customer_id     INT NOT NULL,
  plate_number    VARCHAR(25)  NOT NULL UNIQUE,        -- WP BAA-4821 (no plate yet: 'UNREG ' + temp_number)
  temp_number     VARCHAR(25)  NULL,                   -- Unregistered No. (chassis / temporary no.), kept after the plate arrives
  make_model      VARCHAR(100) NOT NULL,
  chassis_no      VARCHAR(50),
  engine_no       VARCHAR(50),
  model_year      VARCHAR(4),
  fuel_type       ENUM('Petrol','EV') NULL,            -- Petrol or electric (EV) bike
  current_mileage INT NOT NULL DEFAULT 0,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bikes_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE staff (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  employee_no   VARCHAR(20)  NULL UNIQUE,            -- Employee number (optional)
  full_name     VARCHAR(120) NOT NULL,
  role          VARCHAR(60)  NOT NULL,
  phone         VARCHAR(20),
  base_salary   DECIMAL(12,2) NOT NULL,          -- Rs per month, or Rs per day when pay_basis = 'Daily'
  pay_basis     ENUM('Monthly','Daily') NOT NULL DEFAULT 'Monthly',
  overtime_rate DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  labor_share_pct DECIMAL(5,2) NULL,                 -- fixed % of a job's labour charge (NULL = typed per invoice)
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Every Employee No. ever given out. A number is never reused - not even after the person resigns or the number is changed.
CREATE TABLE employee_numbers (
  employee_no VARCHAR(20) PRIMARY KEY,
  staff_id    INT NOT NULL,
  assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_employee_numbers_staff (staff_id)
) ENGINE=InnoDB;

-- Parts incentive per staff member and month: a % of the net income on parts they sold, or a fixed amount.
CREATE TABLE parts_incentives (
  staff_id        INT NOT NULL,
  incentive_month CHAR(7) NOT NULL,
  mode            ENUM('pct','amount') NOT NULL,
  value           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (staff_id, incentive_month)
) ENGINE=InnoDB;

-- Labour charges incentive per mechanic and month: a % of the labour charges credited to them, or a fixed amount.
CREATE TABLE labour_incentives (
  staff_id        INT NOT NULL,
  incentive_month CHAR(7) NOT NULL,
  mode            ENUM('pct','amount') NOT NULL,
  value           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (staff_id, incentive_month)
) ENGINE=InnoDB;

CREATE TABLE inventory_parts (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  sku             VARCHAR(40)  NOT NULL UNIQUE,
  part_name       VARCHAR(150) NOT NULL,
  category        VARCHAR(60)  NOT NULL,
  cost_price      DECIMAL(12,2) NOT NULL,
  selling_price   DECIMAL(12,2) NOT NULL,
  stock_qty       INT NOT NULL DEFAULT 0,
  min_stock_alert INT NOT NULL DEFAULT 5,
  warranty        VARCHAR(50) NULL,                    -- e.g. '6 months', '1 year'
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE quotations (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  quote_number VARCHAR(25) NOT NULL UNIQUE,            -- QT-2026-019
  customer_id  INT NULL,                               -- linked registered customer (optional)
  bike_id      INT NULL,                               -- linked registered bike (optional)
  guest_name   VARCHAR(120) NULL,                      -- details as typed on the quotation form
  guest_phone  VARCHAR(20)  NULL,
  guest_plate  VARCHAR(25)  NULL,
  guest_model  VARCHAR(100) NULL,
  quote_date   DATE NOT NULL,
  valid_until  DATE NOT NULL,
  discount     DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status       ENUM('Pending','Converted','Rejected') NOT NULL DEFAULT 'Pending',
  notes        TEXT,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_quotations_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_quotations_bike FOREIGN KEY (bike_id) REFERENCES bikes(id)
) ENGINE=InnoDB;

CREATE TABLE quotation_items (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  quotation_id INT NOT NULL,
  item_type    ENUM('part','labor') NOT NULL,
  part_id      INT NULL,
  staff_id    INT NULL,                               -- labour line: staff member credited in payroll
  description  VARCHAR(150) NOT NULL,
  quantity     INT NOT NULL DEFAULT 1,
  unit_price   DECIMAL(12,2) NOT NULL,
  discount     DECIMAL(12,2) NOT NULL DEFAULT 0.00,   -- per-line discount (LKR)
  CONSTRAINT fk_qitems_quotation FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  CONSTRAINT fk_qitems_part FOREIGN KEY (part_id) REFERENCES inventory_parts(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE job_cards (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  job_number      VARCHAR(25) NOT NULL UNIQUE,         -- JOB-2026-084
  customer_id     INT NOT NULL,
  bike_id         INT NOT NULL,
  mechanic_id     INT NULL,
  quotation_id    INT NULL,
  service_types   VARCHAR(255) NULL,                  -- selected service types, e.g. "Full Service, Oil Change"
  reported_issues TEXT NOT NULL,
  odometer_in     INT NOT NULL DEFAULT 0,
  status          ENUM('Pending','In Progress','Waiting for Parts','Warranty','Ready for Pickup','Completed') NOT NULL DEFAULT 'Pending',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_job_status (status),
  CONSTRAINT fk_jobs_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_jobs_bike FOREIGN KEY (bike_id) REFERENCES bikes(id),
  CONSTRAINT fk_jobs_mechanic FOREIGN KEY (mechanic_id) REFERENCES staff(id) ON DELETE SET NULL,
  CONSTRAINT fk_jobs_quotation FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE job_card_items (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  job_card_id INT NOT NULL,
  item_type   ENUM('part','labor') NOT NULL,
  part_id     INT NULL,
  staff_id    INT NULL,                               -- labour line: staff member credited in payroll
  description VARCHAR(150) NOT NULL,
  quantity    INT NOT NULL DEFAULT 1,
  unit_price  DECIMAL(12,2) NOT NULL,
  discount    DECIMAL(12,2) NOT NULL DEFAULT 0.00,    -- per-line discount (LKR)
  CONSTRAINT fk_jitems_job FOREIGN KEY (job_card_id) REFERENCES job_cards(id) ON DELETE CASCADE,
  CONSTRAINT fk_jitems_part FOREIGN KEY (part_id) REFERENCES inventory_parts(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE invoices (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  invoice_number VARCHAR(25) NOT NULL UNIQUE,          -- INV-2026-140
  job_card_id    INT NULL UNIQUE,                      -- a job card can be invoiced once
  customer_id    INT NULL,                             -- NULL for a walk-in parts sale
  bike_id        INT NULL,                             -- NULL for a parts sale (no bike)
  guest_name     VARCHAR(120) NULL,                    -- walk-in customer (parts sale)
  guest_phone    VARCHAR(20)  NULL,
  is_parts_sale  TINYINT(1) NOT NULL DEFAULT 0,        -- counter sale of spare parts (Parts Sales page)
  next_service_km INT NULL,                            -- odometer reading for the next service (printed on the bill)
  cashier_name   VARCHAR(80) NULL,                     -- who took the money for a parts sale (printed on the receipt)
  invoice_date   DATE NOT NULL,
  due_date       DATE NOT NULL,
  subtotal       DECIMAL(12,2) NOT NULL,
  discount       DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  total_amount   DECIMAL(12,2) NOT NULL,
  paid_amount    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  payment_method ENUM('Cash','Card','Bank Transfer','Credit','Split') NOT NULL,  -- Split = several methods
  status         ENUM('Paid','Partial Credit','Unpaid Credit') NOT NULL DEFAULT 'Paid',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_invoice_status (status),
  CONSTRAINT fk_invoices_job FOREIGN KEY (job_card_id) REFERENCES job_cards(id) ON DELETE SET NULL,
  CONSTRAINT fk_invoices_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_invoices_bike FOREIGN KEY (bike_id) REFERENCES bikes(id)
) ENGINE=InnoDB;

CREATE TABLE invoice_items (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id  INT NOT NULL,
  item_type   ENUM('part','labor') NOT NULL,
  part_id     INT NULL,
  staff_id    INT NULL,                               -- labour line: staff member credited in payroll
  description VARCHAR(150) NOT NULL,
  quantity    INT NOT NULL DEFAULT 1,
  unit_price  DECIMAL(12,2) NOT NULL,
  discount    DECIMAL(12,2) NOT NULL DEFAULT 0.00,    -- per-line discount (LKR)
  warranty    VARCHAR(50) NULL,                       -- copied from the part when invoiced
  CONSTRAINT fk_iitems_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  CONSTRAINT fk_iitems_part FOREIGN KEY (part_id) REFERENCES inventory_parts(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE invoice_payments (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id     INT NOT NULL,
  payment_date   DATE NOT NULL,
  amount         DECIMAL(12,2) NOT NULL,
  payment_method ENUM('Cash','Card','Bank Transfer') NOT NULL,
  bank_id        INT NULL,                              -- Card / Bank Transfer paid into this bank: also a Bank Ledger deposit
  note           VARCHAR(255),
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payments_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE payroll_records (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  staff_id          INT NOT NULL,
  payroll_month     CHAR(7) NOT NULL,                  -- YYYY-MM
  working_days      DECIMAL(4,1) NOT NULL DEFAULT 26,
  overtime_hours    DECIMAL(6,2) NOT NULL DEFAULT 0,
  commission_bonus  DECIMAL(12,2) NOT NULL DEFAULT 0,
  advances_deducted DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_payable       DECIMAL(12,2) NULL,                -- snapshot when paid
  is_paid           TINYINT(1) NOT NULL DEFAULT 0,
  paid_at           DATETIME NULL,
  pay_method        ENUM('Cash','Bank') NULL,          -- paid in cash (Cash Ledger) or from a bank (Bank Ledger withdrawal)
  bank_id           INT NULL,
  UNIQUE KEY uq_payroll_staff_month (staff_id, payroll_month),
  CONSTRAINT fk_payroll_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Staff & Payroll → Payroll Settings: allowance types with a default rate, added to every active staff member's pay.
CREATE TABLE allowance_types (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(60) NOT NULL UNIQUE,
  calc         ENUM('amount','pct','daily','manual') NOT NULL DEFAULT 'amount',   -- amount: Rs. / month; pct: % of basic; daily: Rs. / working day (× days worked in Attendance); manual: no rate, amount typed when paid
  default_rate DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  is_active    TINYINT(1) NOT NULL DEFAULT 1,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- A staff member's allowance for a month: amounts changed from the default, and (once paid) the amounts actually paid.
CREATE TABLE payroll_allowances (
  staff_id       INT NOT NULL,
  payroll_month  CHAR(7) NOT NULL,
  allowance_id   INT NOT NULL,
  amount         DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (staff_id, payroll_month, allowance_id),
  INDEX idx_payroll_allowance_type (allowance_id)
) ENGINE=InnoDB;

-- Staff & Payroll → Allowances: which employees get which allowance (optionally at their own rate).
CREATE TABLE staff_allowances (
  staff_id     INT NOT NULL,
  allowance_id INT NOT NULL,
  rate         DECIMAL(12,2) NULL,                 -- this employee's own rate (same unit as the type); NULL = the default rate
  PRIMARY KEY (staff_id, allowance_id),
  INDEX idx_staff_allowance_type (allowance_id)
) ENGINE=InnoDB;

-- Allowances paid out on their own (Cash → Cash Ledger, Bank → Bank Ledger; both under "Allowances").
-- They are deducted from that month's salary, so an allowance is never paid twice.
CREATE TABLE allowance_payments (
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
) ENGINE=InnoDB;

CREATE TABLE activity_logs (
  id                 BIGINT AUTO_INCREMENT PRIMARY KEY,
  module             VARCHAR(50) NOT NULL,
  action_description TEXT NOT NULL,
  performed_by       VARCHAR(100) NOT NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_activity_module (module),
  INDEX idx_activity_created (created_at)
) ENGINE=InnoDB;

-- System users (Settings → System Users). Passwords are stored as scrypt hashes, never plain text.
CREATE TABLE users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(120) NOT NULL,
  username      VARCHAR(50)  NOT NULL UNIQUE,
  email         VARCHAR(120) NULL,
  phone         VARCHAR(20)  NULL,
  role          ENUM('Admin','Manager','Cashier','Mechanic') NOT NULL DEFAULT 'Cashier',
  permissions   TEXT NULL,                               -- JSON privileges per section; NULL = role defaults
  password_hash VARCHAR(255) NOT NULL,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Settings → Business Profile: the shop details on invoices and quotations (one row, id = 1).
CREATE TABLE business_profile (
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
) ENGINE=InnoDB;

-- Settings → Service Categories: quick picks that fill a job card's description.
CREATE TABLE service_categories (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(100) NOT NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Starter categories (part of the structure, so they exist even without demo data).
INSERT INTO service_categories (name) VALUES
  ('Full Service'), ('Oil Change'), ('Brake Service'), ('Chain & Sprocket'), ('Tyre / Tube Repair'),
  ('Electrical / Wiring'), ('Battery Check'), ('Carburetor / Injector Cleaning'), ('Engine Repair'), ('Clutch Adjustment');

-- Service reminders: "bring the bike in for service on this date" — shown under the 🔔 when due.
CREATE TABLE service_reminders (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  bike_id       INT NOT NULL,
  invoice_id    INT NULL,                           -- the invoice that set it (editable on a Completed job)
  reminder_date DATE NOT NULL,
  note          VARCHAR(255) NULL,
  details       TEXT NULL,                          -- follow-up details, added / edited on the Service Reminders page
  status        ENUM('Pending','Done') NOT NULL DEFAULT 'Pending',
  done_at       DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_reminder_due (status, reminder_date),
  INDEX idx_reminder_invoice (invoice_id),
  CONSTRAINT fk_reminders_bike FOREIGN KEY (bike_id) REFERENCES bikes(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Staff attendance: one row per staff member per day.
CREATE TABLE staff_attendance (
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
) ENGINE=InnoDB;

-- Salary advances, recorded date-wise; a month's advances are deducted in that month's payroll.
CREATE TABLE salary_advances (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  staff_id   INT NOT NULL,
  adv_date   DATE NOT NULL,
  amount     DECIMAL(12,2) NOT NULL,
  note       VARCHAR(255) NULL,
  pay_method ENUM('Cash','Bank') NOT NULL DEFAULT 'Cash',   -- Cash: Cash Ledger; Bank: a Bank Ledger withdrawal (bank_transactions.salary_advance_id)
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_advances_staff_date (staff_id, adv_date),
  CONSTRAINT fk_advances_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Staff & Payroll → Advances & Deductions: amounts taken off a staff member's pay for that month (fine, damage, loan recovery …).
-- No money is paid out for a deduction, so neither ledger changes.
CREATE TABLE salary_deductions (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  staff_id   INT NOT NULL,
  ded_date   DATE NOT NULL,
  amount     DECIMAL(12,2) NOT NULL,
  reason     VARCHAR(150) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_deductions_staff_date (staff_id, ded_date),
  CONSTRAINT fk_deductions_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Approvals: sections whose Staff edits wait for an Admin (Approvals page), and the held changes.
CREATE TABLE approval_settings (
  module_key VARCHAR(40) PRIMARY KEY,
  enabled    TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
INSERT INTO approval_settings (module_key, enabled) VALUES
  ('customers', 1), ('quotations', 1), ('billing', 1), ('bank', 1), ('cashbook', 1), ('inventory', 1), ('purchases', 1), ('payroll', 1), ('parts_incentive', 1), ('settings', 1), ('jobs', 0), ('attendance', 0), ('reminders', 0);

CREATE TABLE change_requests (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  action_key        VARCHAR(80)  NOT NULL,                -- e.g. 'inventory.updatePart'
  module_key        VARCHAR(40)  NOT NULL,
  kind              ENUM('edit','delete') NOT NULL,
  label             VARCHAR(120) NOT NULL,
  subject           VARCHAR(255) NULL,                    -- the record, e.g. 'Engine Oil 1L (OIL-1)'
  args              JSON NOT NULL,                        -- the action's arguments, replayed on approval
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
) ENGINE=InnoDB;

-- Spare Parts → every CSV / Excel import (price list update) and the reference images attached to it.
CREATE TABLE price_list_imports (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  file_name    VARCHAR(200) NOT NULL,
  columns_text VARCHAR(255) NOT NULL DEFAULT '',
  note         VARCHAR(255) NULL,
  rows_added   INT NOT NULL DEFAULT 0,
  rows_updated INT NOT NULL DEFAULT 0,
  status       ENUM('In progress','Done','Incomplete') NOT NULL DEFAULT 'In progress',
  imported_by  VARCHAR(100) NOT NULL,
  imported_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE price_list_images (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  import_id  INT NOT NULL,
  file_name  VARCHAR(200) NOT NULL,
  mime       VARCHAR(40)  NOT NULL,
  size_bytes INT NOT NULL,
  data       MEDIUMBLOB   NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_price_list_images_import (import_id),
  CONSTRAINT fk_price_list_images_import FOREIGN KEY (import_id) REFERENCES price_list_imports(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Settings → Suppliers (who spare parts are bought from).
CREATE TABLE suppliers (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(120) NOT NULL UNIQUE,
  phone      VARCHAR(20) NULL,
  address    VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Supplier invoices (spare-part purchases). Credit/cheque ones show in the Cash Book until Done.
CREATE TABLE purchase_invoices (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  supplier_id  INT NOT NULL,
  bill_no      VARCHAR(50) NULL,
  bill_date    DATE NOT NULL,
  credit_days  INT NULL,                               -- credit period (days); due_date = bill_date + this
  delivery_date DATE NULL,
  order_no     VARCHAR(50) NULL,                       -- CO no on the supplier bill
  total        DECIMAL(12,2) NOT NULL,
  paid_amount  DECIMAL(12,2) NOT NULL DEFAULT 0.00,     -- sum of purchase_payments
  payment_type ENUM('Cash','Credit','Cheque') NOT NULL,
  due_date     DATE NULL,
  cheque_no    VARCHAR(50) NULL,
  cheque_bank  VARCHAR(80) NULL,
  cheque_status ENUM('Pending','Done') NOT NULL DEFAULT 'Pending', -- cheque bills: Done once the cheque has cleared
  status       ENUM('Pending','In Progress','Done') NOT NULL DEFAULT 'Pending',
  paid_date    DATE NULL,
  note         VARCHAR(255) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_purchase_status (status, due_date),
  CONSTRAINT fk_purchase_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
) ENGINE=InnoDB;

CREATE TABLE purchase_invoice_items (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  purchase_id INT NOT NULL,
  part_id     INT NULL,
  description VARCHAR(150) NOT NULL,
  quantity    INT NOT NULL,
  unit_cost   DECIMAL(12,2) NOT NULL,                  -- unit price on the supplier bill
  discount    DECIMAL(12,2) NOT NULL DEFAULT 0.00,     -- line discount (LKR); value = qty × unit_cost − discount
  CONSTRAINT fk_pitems_purchase FOREIGN KEY (purchase_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  CONSTRAINT fk_pitems_part FOREIGN KEY (part_id) REFERENCES inventory_parts(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Payments made on supplier bills (part payments allowed). Only Cash payments move the Cashbook.
CREATE TABLE purchase_payments (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  purchase_id INT NOT NULL,
  pay_date    DATE NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  method      ENUM('Cash','Bank Transfer','Cheque') NOT NULL,
  cheque_no   VARCHAR(50) NULL,
  cheque_status ENUM('Pending','Done') NOT NULL DEFAULT 'Pending', -- cheque payments: Done once the cheque has cleared
  note        VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pp_date (method, pay_date),
  CONSTRAINT fk_pp_purchase FOREIGN KEY (purchase_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Petty Cash Book: cash in / out by category (expenses, bank deposits, ...) — paid now, or due later.
-- Job Cards → Warranty Claims: a job card moved to "Warranty" opens a claim (Bike No, warranty no, Send / Complete / Return dates).
CREATE TABLE warranty_claims (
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
) ENGINE=InnoDB;

-- Staff remarks on how a warranty claim is being resolved.
CREATE TABLE warranty_claim_remarks (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  claim_id   INT NOT NULL,
  remark     VARCHAR(500) NOT NULL,
  created_by VARCHAR(100) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_warranty_claim_remarks_claim (claim_id),
  CONSTRAINT fk_warranty_claim_remarks_claim FOREIGN KEY (claim_id) REFERENCES warranty_claims(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Spare Parts → Replacement Stock: warranty replacement parts (ordered by a claim, or received for a bike's claim). Kept apart
-- from retail stock (never sold, never in retail lists) and linked to the claim, bike and job card.
CREATE TABLE warranty_stock (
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
) ENGINE=InnoDB;

CREATE TABLE expenses (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  exp_date    DATE NOT NULL,
  category    VARCHAR(40) NOT NULL DEFAULT 'Expense',  -- Expense, Bank Deposit, Supplier Payment, Cash In / Top-up, Other
  subcategory VARCHAR(60) NULL,                         -- Settings → Cash Categories → sub category (optional)
  description VARCHAR(200) NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  pay_type    ENUM('Cash','Due') NOT NULL,
  due_date    DATE NULL,
  status      ENUM('Pending','In Progress','Done') NOT NULL DEFAULT 'Done',
  paid_date   DATE NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_expenses_date (exp_date),
  INDEX idx_expenses_status (pay_type, status)
) ENGINE=InnoDB;

-- Bank Ledger: the shop's bank accounts, and money in / out of each.
CREATE TABLE banks (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(80) NOT NULL,
  account_no      VARCHAR(40) NULL,
  branch          VARCHAR(80) NULL,
  opening_balance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  is_active       TINYINT(1) NOT NULL DEFAULT 1,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- A Cash Deposit also writes a "Bank Deposit" line in the Cash Ledger (expense_id), so cash goes down and the bank goes up.
CREATE TABLE bank_transactions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  bank_id     INT NOT NULL,
  txn_date    DATE NOT NULL,
  txn_type    ENUM('Cash Deposit','Deposit','Withdrawal') NOT NULL,
  amount      DECIMAL(12,2) NOT NULL,
  description VARCHAR(200) NOT NULL,
  expense_id  INT NULL,
  category    VARCHAR(60) NULL,                         -- Deposits / withdrawals: Settings → Bank Categories
  invoice_payment_id INT NULL,                          -- a customer's invoice payment into this bank (one entry per payment)
  payroll_record_id  INT NULL,                          -- a salary paid from this bank (one entry per payslip)
  purchase_payment_id INT NULL,                         -- a supplier bill paid from this bank by Bank Transfer / Cheque (one entry per payment)
  salary_advance_id  INT NULL,                          -- a salary advance paid from this bank (one entry per advance)
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bank_txn_payment (invoice_payment_id),
  UNIQUE KEY uq_bank_txn_payroll (payroll_record_id),
  UNIQUE KEY uq_bank_txn_purchase_payment (purchase_payment_id),
  UNIQUE KEY uq_bank_txn_salary_advance (salary_advance_id),
  INDEX idx_bank_txn (bank_id, txn_date),
  INDEX idx_bank_txn_expense (expense_id),
  CONSTRAINT fk_bank_txn_bank FOREIGN KEY (bank_id) REFERENCES banks(id)
) ENGINE=InnoDB;

-- Settings → Bank Categories (user-defined). kind: income (deposits), expense or drawings (withdrawals).
-- Income and expenses count towards net profit; owner drawings do not.
CREATE TABLE bank_withdrawal_categories (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(60) NOT NULL UNIQUE,
  kind       ENUM('expense','income','drawings') NOT NULL DEFAULT 'expense',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT INTO bank_withdrawal_categories (name, kind) VALUES
  ('Bank Charges', 'expense'), ('Supplier Payment', 'expense'), ('Other', 'expense'),
  ('Customer Payment', 'income'), ('Interest', 'income'), ('Owner Drawings', 'drawings');

-- Settings → Cash Categories: the kinds of Petty Cash Book entry (direction, expense or not, can be due).
CREATE TABLE cash_categories (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(40) NOT NULL UNIQUE,
  flow       ENUM('in','out') NOT NULL DEFAULT 'out',
  is_expense TINYINT(1) NOT NULL DEFAULT 0,
  can_be_due TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT INTO cash_categories (name, flow, is_expense, can_be_due) VALUES
  ('Expense', 'out', 1, 1), ('Bank Deposit', 'out', 0, 0), ('Supplier Payment', 'out', 0, 1),
  ('Cash In / Top-up', 'in', 0, 0), ('Cash Handover', 'out', 0, 0), ('Other', 'out', 0, 1);

-- Settings → Cash Categories: sub categories under a category (e.g. Expense → Electricity).
CREATE TABLE cash_subcategories (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  category_id INT NOT NULL,
  name        VARCHAR(60) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cash_sub (category_id, name),
  CONSTRAINT fk_cash_sub_category FOREIGN KEY (category_id) REFERENCES cash_categories(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Bike Registration: the Make & Model dropdown (new models are added with the "New" button).
CREATE TABLE bike_models (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(100) NOT NULL UNIQUE,
  fuel_type  ENUM('Petrol','EV') NULL,                 -- bike type of this model
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT INTO bike_models (name, fuel_type) VALUES
  ('Bajaj Pulsar 150','Petrol'), ('Bajaj Pulsar N160','Petrol'), ('Bajaj Pulsar NS200','Petrol'), ('Bajaj Platina 100','Petrol'),
  ('Bajaj CT 100','Petrol'), ('Bajaj Discover 125','Petrol'), ('Honda Dio','Petrol'), ('Honda Shine 125','Petrol'), ('Honda CD 125','Petrol'),
  ('Honda Hornet 160R','Petrol'), ('Honda CB Shine','Petrol'), ('Hero Splendor Plus','Petrol'), ('Hero HF Deluxe','Petrol'),
  ('Hero Pleasure Plus','Petrol'), ('Hero Maestro Edge','Petrol'), ('TVS Apache RTR 160 4V','Petrol'), ('TVS Ntorq 125','Petrol'),
  ('TVS Jupiter','Petrol'), ('TVS XL 100','Petrol'), ('TVS Wego','Petrol'), ('Yamaha FZ-S V3','Petrol'), ('Yamaha FZ V2','Petrol'),
  ('Yamaha Ray ZR','Petrol'), ('Yamaha Fascino','Petrol'), ('Suzuki Gixxer','Petrol'), ('Suzuki Access 125','Petrol'),
  ('TVS iQube','EV'), ('Bajaj Chetak','EV'), ('Ather 450X','EV'), ('Ola S1 Pro','EV'), ('Hero Vida V1','EV'),
  ('Yadea G5','EV'), ('Yadea DT3','EV'), ('Revolt RV400','EV'), ('Niu NQi','EV');
