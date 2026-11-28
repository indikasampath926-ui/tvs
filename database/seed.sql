-- MotoCare Pro — demo data (same records as the HTML prototype)

INSERT INTO customers (id, customer_code, full_name, phone, nic_number, address, created_at) VALUES
(1, 'CUST-1001', 'Nuwan Jayasinghe',       '077 452 8910', '199214502819', 'No. 42, High Level Road, Nugegoda', '2026-10-12 09:00:00'),
(2, 'CUST-1002', 'Dilshan Wickramasinghe', '071 883 1204', '199528901432', '18/B, Galle Road, Panadura',        '2026-10-18 09:00:00'),
(3, 'CUST-1003', 'Chaminda Bandara',       '076 912 4401', '198807203910', '105, Kandy Road, Kadawatha',        '2026-11-02 09:00:00'),
(4, 'CUST-1004', 'Tharindu Silva',         '075 309 7782', '199831100541', '29, Station Road, Ratnapura',       '2026-11-10 09:00:00');

INSERT INTO bikes (id, customer_id, plate_number, make_model, chassis_no, engine_no, model_year, current_mileage) VALUES
(1, 1, 'WP BAA-4821', 'Bajaj Pulsar NS200',    'MD2A36FZ8MCK48210', 'JLYCMK91042', '2021', 24500),
(2, 2, 'WP BCK-9104', 'Yamaha FZ-S V3',        'ME1RG5258L0091042', 'G3N4E009184', '2022', 18200),
(3, 3, 'WP BDE-3319', 'Honda Hornet 160R',     'ME4KC2398K8033191', 'KC23E804421', '2020', 31800),
(4, 4, 'SG BBF-7740', 'TVS Apache RTR 160 4V', 'MD637AE49M2B77401', 'AE4BM288310', '2023', 12450);

INSERT INTO staff (id, full_name, role, phone, base_salary, overtime_rate) VALUES
(1, 'Saman Kumara',    'Senior Mechanic',                  '077 112 3344', 65000, 450),
(2, 'Ruwan Pradeep',   'Engine & Electrical Specialist',   '071 556 7788', 58000, 400),
(3, 'Kavindu Lakshan', 'Junior Technician / Service Wash', '076 334 9900', 42000, 300);

INSERT INTO payroll_records (staff_id, payroll_month, working_days, overtime_hours, commission_bonus, advances_deducted, net_payable, is_paid, paid_at) VALUES
(1, '2026-11', 25, 12, 8500, 5000, NULL, 0, NULL),
(2, '2026-11', 26,  8, 6200,    0, NULL, 0, NULL),
(3, '2026-11', 24,  6, 2500, 3000, 43300, 1, '2026-11-27 17:00:00');

INSERT INTO inventory_parts (id, sku, part_name, category, cost_price, selling_price, stock_qty, min_stock_alert) VALUES
(1, 'OIL-MOT-10W40',     'Motul 5100 10W-40 4T Semi-Synthetic (1L)',     'Engine Oil',   2850, 3600, 18, 6),
(2, 'BRK-PAD-NS200',     'Bajaj Pulsar NS200 Front Disc Brake Pads',     'Brakes',       1100, 1650,  3, 5),
(3, 'CHN-KIT-FZV3',      'Rolon Chain & Sprocket Kit (Yamaha FZ-S V3)',  'Transmission', 4400, 5800,  5, 3),
(4, 'FLT-AIR-HNT160',    'Honda Hornet 160R OEM Air Filter Element',     'Filters',       950, 1450,  2, 4),
(5, 'SPK-NGK-CPR8EA',    'NGK Iridium Spark Plug CPR8EAIX-9',            'Ignition',     1800, 2500, 12, 4),
(6, 'OIL-FLT-UNIVERSAL', 'Bajaj / KTM Oil Filter Cartridge',             'Filters',       320,  550, 24, 8);

INSERT INTO quotations (id, quote_number, customer_id, bike_id, quote_date, valid_until, discount, status, notes, created_at) VALUES
(1, 'QT-2026-019', 3, 3, '2026-11-27', '2026-12-04', 500, 'Pending', 'Top-end overhaul & air filter replacement estimate for Honda Hornet 160R.', '2026-11-27 16:10:00');

INSERT INTO quotation_items (quotation_id, item_type, part_id, description, quantity, unit_price) VALUES
(1, 'part',  1,    'Motul 5100 10W-40 4T Semi-Synthetic (1L)',     1, 3600),
(1, 'part',  4,    'Honda Hornet 160R OEM Air Filter Element',     1, 1450),
(1, 'part',  5,    'NGK Iridium Spark Plug CPR8EAIX-9',            1, 2500),
(1, 'labor', NULL, 'Carburetor Overhaul & Valve Clearance Tuning', 1, 3500);

INSERT INTO job_cards (id, job_number, customer_id, bike_id, mechanic_id, reported_issues, odometer_in, status, created_at) VALUES
(1, 'JOB-2026-084', 1, 1, 1, 'Full service, engine oil replacement, front brake squeaking noise & chain slack adjustment.', 24500, 'In Progress',      '2026-11-28 08:45:00'),
(2, 'JOB-2026-085', 2, 2, 2, 'Chain sprocket worn out, starting trouble in the morning.',                                 18200, 'Ready for Pickup', '2026-11-27 14:20:00'),
(3, 'JOB-2026-086', 4, 4, 3, 'Regular 12,000km oil change & air filter inspection.',                                      12450, 'Pending',          '2026-11-28 11:15:00');

INSERT INTO job_card_items (job_card_id, item_type, part_id, description, quantity, unit_price) VALUES
(1, 'part',  1,    'Motul 5100 10W-40 4T Semi-Synthetic (1L)',     1, 3600),
(1, 'part',  2,    'Bajaj Pulsar NS200 Front Disc Brake Pads',     1, 1650),
(1, 'part',  6,    'Bajaj / KTM Oil Filter Cartridge',             1,  550),
(1, 'labor', NULL, 'Full Service & Brake Caliper Cleaning Labor',  1, 2200),
(2, 'part',  3,    'Rolon Chain & Sprocket Kit (Yamaha FZ-S V3)',  1, 5800),
(2, 'part',  5,    'NGK Iridium Spark Plug CPR8EAIX-9',            1, 2500),
(2, 'labor', NULL, 'Chain Sprocket Replacement & EFI Tuning',      1, 1800),
(3, 'part',  1,    'Motul 5100 10W-40 4T Semi-Synthetic (1L)',     1, 3600),
(3, 'labor', NULL, 'General Service & Chain Lube',                 1, 1200);

INSERT INTO invoices (id, invoice_number, job_card_id, customer_id, bike_id, invoice_date, due_date, subtotal, discount, total_amount, paid_amount, payment_method, status, created_at) VALUES
(1, 'INV-2026-140', NULL, 3, 3, '2026-11-20', '2026-12-05', 12400, 400, 12000, 5000, 'Credit', 'Partial Credit', '2026-11-20 17:05:00'),
(2, 'INV-2026-141', NULL, 1, 1, '2026-11-24', '2026-11-24',  6100,   0,  6100, 6100, 'Card',   'Paid',           '2026-11-24 10:00:00');

INSERT INTO invoice_items (invoice_id, item_type, part_id, description, quantity, unit_price) VALUES
(1, 'part',  3,    'Rolon Chain & Sprocket Kit',       1, 5800),
(1, 'part',  1,    'Motul 5100 10W-40 4T (1L)',        1, 3600),
(1, 'labor', NULL, 'Full Service & Suspension Check',  1, 3000),
(2, 'part',  5,    'NGK Iridium Spark Plug',           1, 2500),
(2, 'part',  1,    'Motul 5100 10W-40 4T (1L)',        1, 3600);

INSERT INTO invoice_payments (invoice_id, payment_date, amount, payment_method, note) VALUES
(1, '2026-11-20', 5000, 'Cash', 'Initial advance on credit bill'),
(2, '2026-11-24', 6100, 'Card', 'POS Visa Terminal');

INSERT INTO activity_logs (module, action_description, performed_by, created_at) VALUES
('Billing & Credit', 'Issued Credit Invoice INV-2026-140 (Balance due: Rs. 7,000.00) to Chaminda Bandara', 'Kasun Perera', '2026-11-20 17:05:00'),
('Quotations',       'Generated Quotation QT-2026-019 (Rs. 10,550.00) for Chaminda Bandara',             'Kasun Perera', '2026-11-27 16:10:00'),
('Job Cards',        'Assigned Saman Kumara to JOB-2026-084 (WP BAA-4821)',                               'Kasun Perera', '2026-11-28 08:45:00'),
('Inventory',        'Low stock warning triggered for Bajaj Pulsar NS200 Front Disc Brake Pads (3 left)', 'System',       '2026-11-28 09:30:00'),
('Job Cards',        'Created Job Card JOB-2026-086 for SG BBF-7740 (Tharindu Silva)',                    'Kasun Perera', '2026-11-28 11:15:00');
