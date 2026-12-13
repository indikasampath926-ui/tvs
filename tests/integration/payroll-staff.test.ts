import { beforeEach, describe, expect, it } from 'vitest';
import { createPartsSale } from '@/actions/billing';
import { addStaff, markStaffResigned, setStaffEmployeeNo } from '@/actions/payroll';
import { getIncentiveInvoice, savePartsIncentive, setPartLineEmployee } from '@/actions/parts-incentive';
import { getPartsIncentiveLines, getPartsIncentives, getPayroll } from '@/lib/data';
import { execute } from '@/lib/db';
import { calcPartsIncentive } from '@/lib/payroll';
import { addPartFixture, fails, ok, one, resetDb, signInAs } from './helpers';

beforeEach(async () => {
  const u = await resetDb();
  signInAs(u.admin);
});

const empNo = (name: string) => one<{ no: string | null }>('SELECT employee_no AS no FROM staff WHERE full_name = ?', [name]);

describe('staff employee number', () => {
  it('saves the Employee No. (upper-case), keeps it unique and lets it be changed or cleared', async () => {
    ok(await addStaff({ employeeNo: ' emp-001 ', name: 'Saman Kumara', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    expect((await empNo('Saman Kumara')).no).toBe('EMP-001');

    fails(
      await addStaff({ employeeNo: 'EMP-001', name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }),
      /already given to Saman Kumara/,
    );
    ok(await addStaff({ name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    expect((await empNo('Ruwan Pradeep')).no).toBeNull();

    const { id } = await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Ruwan Pradeep'");
    fails(await setStaffEmployeeNo(id, 'emp-001'), /already given/);
    ok(await setStaffEmployeeNo(id, 'EMP-002'));
    const rows = await getPayroll('2026-12');
    expect(rows.map((r) => r.employeeNo)).toEqual(['EMP-001', 'EMP-002']);

    ok(await setStaffEmployeeNo(id, ''));
    expect((await empNo('Ruwan Pradeep')).no).toBeNull();
  });

  it('never gives out a number again: not after it is changed, and not after the employee resigns', async () => {
    const add = (employeeNo: string, name: string) => addStaff({ employeeNo, name, role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 });
    ok(await add('EMP-001', 'Saman Kumara'));
    ok(await add('EMP-002', 'Ruwan Pradeep'));
    const saman = await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Saman Kumara'");

    // Changed number: the old one stays reserved for Saman (he may switch back), nobody else gets it.
    ok(await setStaffEmployeeNo(saman.id, 'EMP-010'));
    fails(await add('EMP-001', 'Kavindu Lakshan'), /already given to Saman Kumara.*never reused/);
    ok(await setStaffEmployeeNo(saman.id, 'EMP-001'));

    // Resigned and joined again: must be registered with a new number.
    ok(await markStaffResigned(saman.id));
    expect((await getPayroll('2026-12')).map((r) => r.name)).toEqual(['Ruwan Pradeep']);
    fails(await add('EMP-001', 'Saman Kumara'), /already given to Saman Kumara \(resigned\)/);
    fails(await add('EMP-010', 'Saman Kumara'), /resigned/);
    ok(await add('EMP-003', 'Saman Kumara'));
    expect((await getPayroll('2026-12')).map((r) => r.employeeNo)).toEqual(['EMP-002', 'EMP-003']);
  });
});

describe('parts incentive', () => {
  it('totals the parts each employee sold in the month, applies a % of net income or a fixed amount, and lists the lines', async () => {
    ok(await addStaff({ employeeNo: 'EMP-001', name: 'Saman Kumara', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    ok(await addStaff({ employeeNo: 'EMP-002', name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    const saman = (await one<{ id: number }>("SELECT id FROM staff WHERE employee_no = 'EMP-001'")).id;
    const oil = await addPartFixture('Engine Oil 1L', 2500, 10, 1800); // 700 profit each
    const inv = (
      await execute(
        `INSERT INTO invoices (invoice_number, invoice_date, due_date, subtotal, total_amount, payment_method) VALUES ('INV-T-1', '2026-12-05', '2026-12-05', 5000, 5000, 'Cash')`,
      )
    ).insertId;
    await execute(
      `INSERT INTO invoice_items (invoice_id, item_type, part_id, staff_id, description, quantity, unit_price, discount) VALUES
       (?, 'part', ?, ?, 'Engine Oil 1L', 2, 2500, 200), (?, 'labor', NULL, ?, 'Labour', 1, 1500, 0)`,
      [inv, oil, saman, inv, saman],
    );

    let rows = await getPartsIncentives('2026-12');
    const row = rows.find((r) => r.staffId === saman)!;
    expect(row).toMatchObject({ employeeNo: 'EMP-001', partsQty: 2, revenue: 4800, cost: 3600, mode: null });
    expect(rows.find((r) => r.employeeNo === 'EMP-002')).toMatchObject({ partsQty: 0, revenue: 0 });
    expect(await getPartsIncentives('2026-11').then((r) => r.find((x) => x.staffId === saman)?.partsQty)).toBe(0);

    ok(await savePartsIncentive(saman, '2026-12', 'pct', 10));
    rows = await getPartsIncentives('2026-12');
    expect(calcPartsIncentive(rows.find((r) => r.staffId === saman)!)).toBe(120); // 10% of (4,800 − 3,600)

    ok(await savePartsIncentive(saman, '2026-12', 'amount', 750));
    rows = await getPartsIncentives('2026-12');
    expect(calcPartsIncentive(rows.find((r) => r.staffId === saman)!)).toBe(750);
    fails(await savePartsIncentive(saman, '2026-12', 'pct', 150), /Incentive %/);

    ok(await savePartsIncentive(saman, '2026-12', 'amount', null));
    expect((await getPartsIncentives('2026-12')).find((r) => r.staffId === saman)?.mode).toBeNull();

    const lines = await getPartsIncentiveLines('2026-12');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ invoiceNumber: 'INV-T-1', partName: 'Engine Oil 1L', qty: 2, amount: 4800, cost: 3600, customerName: 'Walk-in customer' });
    expect((await getIncentiveInvoice(inv))?.invoiceNumber).toBe('INV-T-1');
  });

  it('moves a sold part to another employee by Employee No., or removes the employee from it', async () => {
    ok(await addStaff({ employeeNo: 'EMP-001', name: 'Saman Kumara', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    ok(await addStaff({ employeeNo: 'EMP-002', name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    const saman = (await one<{ id: number }>("SELECT id FROM staff WHERE employee_no = 'EMP-001'")).id;
    const ruwan = (await one<{ id: number }>("SELECT id FROM staff WHERE employee_no = 'EMP-002'")).id;
    const oil = await addPartFixture('Engine Oil 1L', 2500, 10, 1800);
    const inv = (
      await execute(
        `INSERT INTO invoices (invoice_number, invoice_date, due_date, subtotal, total_amount, payment_method) VALUES ('INV-T-2', '2026-12-05', '2026-12-05', 2500, 2500, 'Cash')`,
      )
    ).insertId;
    const lineId = (
      await execute(
        `INSERT INTO invoice_items (invoice_id, item_type, part_id, staff_id, description, quantity, unit_price) VALUES (?, 'part', ?, ?, 'Engine Oil 1L', 1, 2500)`,
        [inv, oil, saman],
      )
    ).insertId;

    fails(await setPartLineEmployee(lineId, 'EMP-999'), /No current employee/);
    ok(await setPartLineEmployee(lineId, 'emp-002'));
    let rows = await getPartsIncentives('2026-12');
    expect(rows.find((r) => r.staffId === saman)?.partsQty).toBe(0);
    expect(rows.find((r) => r.staffId === ruwan)?.partsQty).toBe(1);

    ok(await setPartLineEmployee(lineId, ''));
    rows = await getPartsIncentives('2026-12');
    expect(rows.find((r) => r.staffId === ruwan)?.partsQty).toBe(0);
    expect(await getPartsIncentiveLines('2026-12')).toHaveLength(0);
  });

  it('every part on a counter (Parts Sales) sale counts for the cashier', async () => {
    ok(await addStaff({ employeeNo: 'EMP-005', name: 'Preethi', role: 'Cashier', baseSalary: 50000, overtimeRate: 0 }));
    const preethi = (await one<{ id: number }>("SELECT id FROM staff WHERE employee_no = 'EMP-005'")).id;
    const oil = await addPartFixture('Engine Oil 1L', 2500, 10, 1800);
    const plug = await addPartFixture('Spark Plug', 800, 10, 500);
    ok(
      await createPartsSale({
        cashierName: 'Preethi Abeyrathne',
        items: [
          { type: 'part', partId: oil, name: 'Engine Oil 1L', qty: 2, unitPrice: 2500 },
          { type: 'part', partId: plug, name: 'Spark Plug', qty: 1, unitPrice: 800 },
        ],
        discount: 0,
        payments: [{ method: 'Cash', amount: 5800 }],
      }),
    );
    const month = (await one<{ m: string }>("SELECT DATE_FORMAT(invoice_date, '%Y-%m') AS m FROM invoices")).m;
    const row = (await getPartsIncentives(month)).find((r) => r.staffId === preethi);
    expect(row).toMatchObject({ partsQty: 3, revenue: 5800, cost: 4100 });

    // A cashier who isn't on the staff list: the sale still goes through, with no employee on the parts.
    ok(
      await createPartsSale({
        cashierName: 'Nobody Here',
        items: [{ type: 'part', partId: plug, name: 'Spark Plug', qty: 1, unitPrice: 800 }],
        discount: 0,
        payments: [{ method: 'Cash', amount: 800 }],
      }),
    );
    expect(await getPartsIncentiveLines(month)).toHaveLength(2);
  });
});
