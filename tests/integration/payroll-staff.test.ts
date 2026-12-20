import { beforeEach, describe, expect, it } from 'vitest';
import { createPartsSale } from '@/actions/billing';
import {
  addSalaryAdvance,
  addSalaryDeduction,
  addStaff,
  deleteSalaryAdvance,
  deleteSalaryDeduction,
  listAdvanceStaff,
  markSalaryPaid, markStaffResigned, savePayroll, setStaffEmployeeNo } from '@/actions/payroll';
import {
  addAllowanceType,
  deleteAllowancePayment,
  deleteAllowanceType,
  listAllowanceDues,
  recordAllowancePayment,
  setAllowanceActive,
  setAllowanceAssignments,
  updateAllowanceType,
} from '@/actions/allowances';
import { saveAttendance } from '@/actions/attendance';
import { addBank, addBankEntry, deleteBankTransaction } from '@/actions/bank';
import { addExpense, deleteExpense } from '@/actions/expenses';
import { getIncentiveInvoice, savePartsIncentive, setPartLineEmployee } from '@/actions/parts-incentive';
import {
  getAllowanceTypes,
  getAllowancesPage,
  getBankTransactions,
  getBanks,
  getCashOpening,
  getPartsIncentiveLines,
  getPartsIncentives,
  getPayroll,
  getAdvancesPage,
  getSalaryAdvances,
  getSalaryDeductions,
} from '@/lib/data';
import { isoDate } from '@/lib/format';
import { bankProfit } from '@/lib/types';
import { execute, query } from '@/lib/db';
import { calcNetSalary, calcPartsIncentive } from '@/lib/payroll';
import { addPartFixture, fails, ok, one, resetDb, signInAs } from './helpers';

let u: Awaited<ReturnType<typeof resetDb>>;
beforeEach(async () => {
  u = await resetDb();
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

describe('allowances and paying salaries by cash or bank', () => {
  const month = isoDate().slice(0, 7);
  async function staffWithAllowances() {
    ok(await addStaff({ name: 'Saman Kumara', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    const { id } = await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Saman Kumara'");
    ok(await addAllowanceType({ name: 'Transport', calc: 'amount', defaultRate: 3000 }));
    ok(await addAllowanceType({ name: 'Attendance', calc: 'pct', defaultRate: 10 })); // 10% of 50,000 = 5,000
    fails(await addAllowanceType({ name: 'transport', calc: 'amount', defaultRate: 1 }), /already in the list/);
    for (const t of await getAllowanceTypes()) ok(await setAllowanceAssignments(t.id, [{ staffId: id }]));
    return id;
  }
  const row = async (staffId: number) => (await getPayroll(month)).find((r) => r.staffId === staffId)!;

  it('adds the assigned active allowances at their default rate; a payslip can change its own amount', async () => {
    const id = await staffWithAllowances();
    let r = await row(id);
    expect(r.allowances.map((a) => [a.name, a.amount])).toEqual([
      ['Attendance', 5000],
      ['Transport', 3000],
    ]);
    expect(calcNetSalary(r)).toMatchObject({ allowances: 8000, gross: 58000, net: 58000 });

    const transport = r.allowances.find((a) => a.name === 'Transport')!;
    ok(
      await savePayroll(id, month, {
        workingDays: 26,
        overtimeHours: 0,
        commissionBonus: 0,
        allowances: [{ allowanceId: transport.allowanceId, amount: 1500 }],
      }),
    );
    r = await row(id);
    expect(r.allowanceTotal).toBe(6500);

    // A new default follows on the payslip for allowances not changed there; a stopped allowance drops off unpaid payslips.
    const types = await getAllowanceTypes();
    const att = types.find((t) => t.name === 'Attendance')!;
    ok(await updateAllowanceType(att.id, { name: 'Attendance', calc: 'pct', defaultRate: 20 }));
    expect((await row(id)).allowanceTotal).toBe(11500); // 10,000 + 1,500
    ok(await setAllowanceActive(att.id, false));
    expect((await row(id)).allowanceTotal).toBe(1500);
  });

  it('paying in cash: allowances included, stored with the payslip, and the salary is a Cash Ledger cash out', async () => {
    const id = await staffWithAllowances();
    ok(await addExpense({ date: isoDate(), category: 'Cash In / Top-up', description: 'Float', amount: 100000, payType: 'Cash' }));
    ok(await markSalaryPaid(id, month, { method: 'Cash' }));
    const r = await row(id);
    expect(r).toMatchObject({ isPaid: true, payMethod: 'Cash', allowanceTotal: 8000 });
    expect(await getCashOpening(isoDate(1))).toBe(100000 - 58000);
    // A later change to the default doesn't alter the paid payslip, and a paid allowance can't be deleted.
    const t = (await getAllowanceTypes()).find((x) => x.name === 'Transport')!;
    ok(await updateAllowanceType(t.id, { name: 'Transport', calc: 'amount', defaultRate: 9999 }));
    expect((await row(id)).allowanceTotal).toBe(8000);
    fails(await deleteAllowanceType(t.id), /paid payslip/);
    expect(await query('SELECT id FROM bank_transactions')).toHaveLength(0);
  });

  it('paying from a bank: a Bank Ledger withdrawal (Salaries, expense) instead of cash; deleting it marks the salary unpaid', async () => {
    const id = await staffWithAllowances();
    ok(await addBank({ name: 'BOC', openingBalance: 40000 }));
    const bank = (await getBanks())[0];
    fails(await markSalaryPaid(id, month, { method: 'Bank' }), /Bank/);
    // A 58,000 salary from a bank holding 40,000 is allowed: the bank is overdrawn.
    ok(await markSalaryPaid(id, month, { method: 'Bank', bankId: bank.id }));
    expect(await row(id)).toMatchObject({ isPaid: true, payMethod: 'Bank', bankName: 'BOC' });
    const [txn] = await getBankTransactions();
    expect(txn).toMatchObject({ type: 'Withdrawal', amount: 58000, category: 'Salaries', categoryKind: 'expense' });
    expect(txn.payrollRecordId).toBeTruthy();
    expect((await getBanks())[0].balance).toBe(-18000);
    expect(await getCashOpening(isoDate(1))).toBe(0); // not cash
    expect(bankProfit(await getBankTransactions()).expenses).toBe(58000);
    fails(await markSalaryPaid(id, month, { method: 'Bank', bankId: bank.id }), /already been paid/);

    ok(await deleteBankTransaction(txn.id));
    expect(await row(id)).toMatchObject({ isPaid: false, payMethod: null });
    expect((await getBanks())[0].balance).toBe(40000);
  });

  it('a salary advance is paid from the Cash Ledger or a bank, and deducted from the salary either way', async () => {
    const id = await staffWithAllowances(); // net 58,000 before advances
    ok(await addBank({ name: 'BOC', openingBalance: 10000 }));
    const bank = (await getBanks())[0];
    const day = isoDate();
    fails(await addSalaryAdvance(id, day, 1000, '', { method: 'Bank' }), /Pick the bank/);
    ok(await addSalaryAdvance(id, day, 5000, 'Cash advance')); // default: Cash
    ok(await addSalaryAdvance(id, day, 3000, 'Bank advance', { method: 'Bank', bankId: bank.id }));

    // Cash: Cash Ledger only (cash in hand may go negative). Bank: a withdrawal under "Salary Advance", cash untouched.
    expect(await getCashOpening(isoDate(1))).toBe(-5000);
    expect((await getBanks())[0].balance).toBe(7000);
    const [txn] = await getBankTransactions();
    expect(txn).toMatchObject({ type: 'Withdrawal', amount: 3000, category: 'Salary Advance', categoryKind: 'expense' });
    expect(txn.salaryAdvanceId).toBeTruthy();
    expect((await getSalaryAdvances(month)).map((a) => [a.amount, a.method, a.bankName])).toEqual([
      [5000, 'Cash', null],
      [3000, 'Bank', 'BOC'],
    ]);
    // Both are deducted from the salary.
    expect(calcNetSalary(await row(id))).toMatchObject({ gross: 58000, net: 50000 });

    // Deleting the bank withdrawal removes the advance; deleting the cash advance puts the cash back.
    ok(await deleteBankTransaction(txn.id));
    expect((await getBanks())[0].balance).toBe(10000);
    expect(calcNetSalary(await row(id)).net).toBe(53000);
    ok(await deleteSalaryAdvance((await getSalaryAdvances(month))[0].id));
    expect(await getCashOpening(isoDate(1))).toBe(0);

    // Once the salary is paid, a bank advance for that month is locked — in the Bank Ledger too.
    ok(await addSalaryAdvance(id, day, 2000, '', { method: 'Bank', bankId: bank.id }));
    ok(await markSalaryPaid(id, month, { method: 'Bank', bankId: bank.id }));
    const adv = (await getBankTransactions()).find((t) => t.salaryAdvanceId)!;
    fails(await deleteBankTransaction(adv.id), /already paid/);
    expect((await getBanks())[0].balance).toBe(10000 - 2000 - 56000);
  });

  it('the Cash / Bank Ledger "Salary Advance" form lists employees for the month, and a loose Salary Advance withdrawal is refused', async () => {
    const id = await staffWithAllowances();
    ok(await addBank({ name: 'BOC', openingBalance: 10000 }));
    const bank = (await getBanks())[0];
    const day = isoDate();
    expect((await listAdvanceStaff(month)).find((s) => s.id === id)).toMatchObject({ salaryPaid: false, advanced: 0 });

    ok(await addSalaryAdvance(id, day, 2500, 'From the Bank Ledger', { method: 'Bank', bankId: bank.id }));
    expect((await listAdvanceStaff(month)).find((s) => s.id === id)).toMatchObject({ advanced: 2500 });
    // Only through the form, so it is always on someone's payroll.
    fails(
      await addBankEntry({ bankId: bank.id, date: day, type: 'Withdrawal', amount: 100, category: 'Salary Advance' }),
      /Salary advances are paid to an employee/,
    );

    ok(await markSalaryPaid(id, month, { method: 'Cash' }));
    expect((await listAdvanceStaff(month)).find((s) => s.id === id)).toMatchObject({ salaryPaid: true });
  });

  it('a deduction is taken off the net pay without touching the Cash or Bank Ledger, and locks once paid', async () => {
    const id = await staffWithAllowances(); // net 58,000
    ok(await addBank({ name: 'BOC', openingBalance: 10000 }));
    const bank = (await getBanks())[0];
    const day = isoDate();
    fails(await addSalaryDeduction(id, day, 500, ''), /Reason/);
    ok(await addSalaryDeduction(id, day, 1500, 'Damaged helmet'));
    ok(await addSalaryAdvance(id, day, 2000, '', { method: 'Bank', bankId: bank.id }));

    expect((await getSalaryDeductions(month)).map((d) => [d.amount, d.reason])).toEqual([[1500, 'Damaged helmet']]);
    expect(await row(id)).toMatchObject({ deductions: 1500, advances: 2000 });
    expect(calcNetSalary(await row(id))).toMatchObject({ gross: 58000, net: 54500 });
    // No money moves for a deduction.
    expect(await getCashOpening(isoDate(1))).toBe(0);
    expect((await getBanks())[0].balance).toBe(8000);

    const page = await getAdvancesPage(month);
    expect(page.advances).toHaveLength(1);
    expect(page.deductions).toHaveLength(1);
    expect(page.staff.find((s) => s.id === id)).toMatchObject({ salaryPaid: false });

    // Paying the salary pays the net after the deduction; then the month is locked.
    ok(await markSalaryPaid(id, month, { method: 'Bank', bankId: bank.id }));
    expect((await getBanks())[0].balance).toBe(8000 - 54500);
    expect((await getAdvancesPage(month)).staff.find((s) => s.id === id)).toMatchObject({ salaryPaid: true });
    fails(await addSalaryDeduction(id, day, 100, 'Late'), /locked/);
    fails(await deleteSalaryDeduction((await getSalaryDeductions(month))[0].id), /locked/);
  });
});

describe('Allowances tab: assigning employees and paying allowances on their own', () => {
  const month = isoDate().slice(0, 7);
  const row = async (staffId: number) => (await getPayroll(month)).find((r) => r.staffId === staffId)!;
  async function setup() {
    ok(await addStaff({ name: 'Saman Kumara', role: 'Mechanic', baseSalary: 50000, overtimeRate: 300 }));
    ok(await addStaff({ name: 'Ruwan Pradeep', role: 'Mechanic', baseSalary: 40000, overtimeRate: 300 }));
    const saman = (await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Saman Kumara'")).id;
    const ruwan = (await one<{ id: number }>("SELECT id FROM staff WHERE full_name = 'Ruwan Pradeep'")).id;
    ok(await addAllowanceType({ name: 'Food', calc: 'amount', defaultRate: 4000 }));
    ok(await addAllowanceType({ name: 'Fuel', calc: 'pct', defaultRate: 5 }));
    const types = await getAllowanceTypes();
    const food = types.find((t) => t.name === 'Food')!;
    const fuel = types.find((t) => t.name === 'Fuel')!;
    return { saman, ruwan, food, fuel };
  }

  it('only assigned employees get an allowance, at the default rate or their own rate', async () => {
    const { saman, ruwan, food, fuel } = await setup();
    expect((await row(saman)).allowances).toEqual([]);
    ok(await setAllowanceAssignments(food.id, [{ staffId: saman }, { staffId: ruwan, rate: 2500 }]));
    ok(await setAllowanceAssignments(fuel.id, [{ staffId: ruwan, rate: '' }])); // 5% of 40,000
    fails(await setAllowanceAssignments(fuel.id, [{ staffId: ruwan, rate: 150 }]), /rate/);
    expect((await row(saman)).allowances.map((a) => [a.name, a.amount])).toEqual([['Food', 4000]]);
    expect((await row(ruwan)).allowances.map((a) => [a.name, a.amount])).toEqual([
      ['Food', 2500],
      ['Fuel', 2000],
    ]);
    expect((await getAllowanceTypes()).find((t) => t.id === food.id)!.assigned).toBe(2);
    // Taking someone off the list removes it from their unpaid payslip.
    ok(await setAllowanceAssignments(food.id, [{ staffId: ruwan, rate: 2500 }]));
    expect((await row(saman)).allowanceTotal).toBe(0);
    const page = await getAllowancesPage(month);
    expect(page.assignments).toHaveLength(2);
    expect(page.rows.find((r) => r.staffId === ruwan)!.allowances).toHaveLength(2);
  });

  it('a cash payment goes to the Cash Ledger under Allowances and is deducted from the salary', async () => {
    const { saman, food } = await setup();
    ok(await setAllowanceAssignments(food.id, [{ staffId: saman }]));
    ok(await addExpense({ date: isoDate(), category: 'Cash In / Top-up', description: 'Float', amount: 100000, payType: 'Cash' }));
    const pay = { staffId: saman, allowanceId: food.id, month, date: isoDate(), method: 'Cash' as const };
    // Up to what is due — only an Admin may enter a custom amount above it.
    signInAs(u.manager);
    fails(await recordAllowancePayment({ ...pay, amount: 5000 }), /Only Rs\. 4,000\.00/);
    signInAs(u.admin);
    ok(await recordAllowancePayment({ ...pay, amount: 1500 }));
    const [exp] = await query<{ id: number; category: string; amount: number }>("SELECT id, category, amount FROM expenses WHERE category = 'Allowances'");
    expect(Number(exp.amount)).toBe(1500);
    expect(await getCashOpening(isoDate(1))).toBe(98500);

    let r = await row(saman);
    expect(r).toMatchObject({ allowanceTotal: 4000, allowancesPaid: 1500 });
    expect(calcNetSalary(r)).toMatchObject({ gross: 54000, net: 52500 });
    // The payslip can't lower the allowance below what was already paid.
    fails(
      await savePayroll(saman, month, { workingDays: 26, overtimeHours: 0, commissionBonus: 0, allowances: [{ allowanceId: food.id, amount: 1000 }] }),
      /already paid/,
    );

    // Deleting the Cash Ledger line removes the allowance payment too.
    ok(await deleteExpense(exp.id));
    expect(await query('SELECT id FROM allowance_payments')).toHaveLength(0);
    expect((await row(saman)).allowancesPaid).toBe(0);

    // Paid again, then the salary: cash out = 54,000 in total (allowance 1,500 + salary 52,500), and the payment is locked.
    ok(await recordAllowancePayment({ ...pay, amount: 1500 }));
    ok(await markSalaryPaid(saman, month, { method: 'Cash' }));
    r = await row(saman);
    expect(r).toMatchObject({ isPaid: true, allowanceTotal: 4000, allowancesPaid: 1500 });
    expect(await getCashOpening(isoDate(1))).toBe(100000 - 54000);
    const [p] = await query<{ id: number }>('SELECT id FROM allowance_payments');
    fails(await deleteAllowancePayment(p.id), /already paid/);
    fails(await recordAllowancePayment({ ...pay, amount: 100 }), /already paid/);
  });

  it('a bank payment is a Bank Ledger withdrawal under Allowances; deleting it removes the payment', async () => {
    const { saman, fuel } = await setup();
    ok(await setAllowanceAssignments(fuel.id, [{ staffId: saman }])); // 5% of 50,000 = 2,500
    ok(await addBank({ name: 'BOC', openingBalance: 1000 }));
    const bank = (await getBanks())[0];
    const pay = { staffId: saman, allowanceId: fuel.id, month, date: isoDate(), amount: 2500, method: 'Bank' as const };
    fails(await recordAllowancePayment(pay), /bank/i);
    // More than the bank holds (1,000) is allowed: the bank goes negative.
    ok(await recordAllowancePayment({ ...pay, bankId: bank.id }));
    const [txn] = await getBankTransactions();
    expect(txn).toMatchObject({ type: 'Withdrawal', amount: 2500, category: 'Allowances', categoryKind: 'expense' });
    expect(txn.allowancePaymentId).toBeTruthy();
    expect((await getBanks())[0].balance).toBe(-1500);
    expect(await getCashOpening(isoDate(1))).toBe(0);
    expect((await getAllowancesPage(month)).payments[0]).toMatchObject({ method: 'Bank', bankName: 'BOC', amount: 2500 });
    signInAs(u.manager);
    fails(await recordAllowancePayment({ ...pay, bankId: bank.id, amount: 1 }), /paid in full/);
    signInAs(u.admin);
    // A type with payments can't be deleted.
    fails(await deleteAllowanceType(fuel.id), /payment/);

    ok(await deleteBankTransaction(txn.id));
    expect(await query('SELECT id FROM allowance_payments')).toHaveLength(0);
    expect((await getBanks())[0].balance).toBe(1000);
  });

  it('Cash / Bank Ledger forms: list what is due, pay it linked to the payslip, and refuse loose "Allowances" entries', async () => {
    const { saman, ruwan, food, fuel } = await setup();
    ok(await setAllowanceAssignments(food.id, [{ staffId: saman }])); // 4,000
    ok(await setAllowanceAssignments(fuel.id, [{ staffId: saman }])); // 5% of 50,000 = 2,500
    // Ruwan has no allowance, so he is not offered.
    let dues = (await listAllowanceDues(month)).employees;
    expect(dues.map((d) => d.staffId)).toEqual([saman]);
    expect(dues[0].allowances.map((a) => [a.name, a.due])).toEqual([
      ['Food', 4000],
      ['Fuel', 2500],
    ]);
    expect(dues.find((d) => d.staffId === ruwan)).toBeUndefined();

    // Cash Ledger → Staff Allowance (Cash), then Bank Ledger → Allowance (Bank).
    ok(await addExpense({ date: isoDate(), category: 'Cash In / Top-up', description: 'Float', amount: 10000, payType: 'Cash' }));
    ok(await addBank({ name: 'BOC', openingBalance: 10000 }));
    const bank = (await getBanks())[0];
    ok(await recordAllowancePayment({ staffId: saman, allowanceId: food.id, month, date: isoDate(), amount: 1000, method: 'Cash' }));
    ok(await recordAllowancePayment({ staffId: saman, allowanceId: fuel.id, month, date: isoDate(), amount: 2500, method: 'Bank', bankId: bank.id }));

    // What is left is due; Fuel is paid in full so it drops off the list.
    // An Admin still sees Fuel (paid in full, due 0) — they may pay a custom amount; others only see what is due.
    expect((await listAllowanceDues(month)).employees[0].allowances.map((a) => [a.name, a.paid, a.due])).toEqual([
      ['Food', 1000, 3000],
      ['Fuel', 2500, 0],
    ]);
    signInAs(u.manager);
    const asManager = await listAllowanceDues(month);
    expect(asManager.customAmount).toBe(false);
    expect(asManager.employees[0].allowances.map((a) => [a.name, a.paid, a.due])).toEqual([['Food', 1000, 3000]]);
    signInAs(u.admin);
    // Both payments are linked to the payslip and taken off the net payable.
    const r = await row(saman);
    expect(r).toMatchObject({ allowanceTotal: 6500, allowancesPaid: 3500 });
    expect(calcNetSalary(r)).toMatchObject({ gross: 56500, net: 53000 });

    // A loose "Allowances" line in either ledger would have no employee and not reach payroll — refused.
    fails(await addExpense({ date: isoDate(), category: 'Allowances', description: 'x', amount: 100, payType: 'Cash' }), /pay an employee/);
    fails(await addBankEntry({ bankId: bank.id, date: isoDate(), type: 'Withdrawal', amount: 100, category: 'Allowances' }), /pick the employee/);

    // Once the salary is paid, the employee is no longer offered for that month.
    ok(await markSalaryPaid(saman, month, { method: 'Cash' }));
    expect((await listAllowanceDues(month)).employees).toEqual([]);
  });

  it('a per-working-day allowance accrues only for days worked in Attendance; an Admin can pay a custom amount', async () => {
    const { saman, ruwan } = await setup();
    ok(await addAllowanceType({ name: 'Meal', calc: 'daily', defaultRate: 300 }));
    const meal = (await getAllowanceTypes()).find((t) => t.name === 'Meal')!;
    ok(await setAllowanceAssignments(meal.id, [{ staffId: saman }, { staffId: ruwan, rate: 400 }]));
    // No attendance yet → nothing accrued.
    expect((await row(saman)).allowances).toMatchObject([{ name: 'Meal', amount: 0, days: 0 }]);

    const day = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
    const mark = (date: string, saman_: string | null, ruwan_: string | null) =>
      saveAttendance(date, [
        { staffId: saman, status: saman_ as never },
        { staffId: ruwan, status: ruwan_ as never },
      ]);
    ok(await mark(day(1), 'Present', 'Present'));
    ok(await mark(day(2), 'Half Day', 'Absent'));
    ok(await mark(day(3), 'Leave', 'Present'));
    ok(await mark(day(4), 'Absent', null));
    // Saman: 1 + ½ = 1.5 days × 300; Ruwan: 2 days × his own rate 400. Absent / leave / unmarked days add nothing.
    expect((await row(saman)).allowances).toMatchObject([{ name: 'Meal', amount: 450, days: 1.5 }]);
    expect((await row(ruwan)).allowances).toMatchObject([{ name: 'Meal', amount: 800, days: 2 }]);

    // An Admin pays a custom amount above what has accrued: the payslip allowance rises to it, net pay is unchanged.
    ok(await addExpense({ date: isoDate(), category: 'Cash In / Top-up', description: 'Float', amount: 10000, payType: 'Cash' }));
    const before = calcNetSalary(await row(saman)).net;
    ok(await recordAllowancePayment({ staffId: saman, allowanceId: meal.id, month, date: isoDate(), amount: 1000, method: 'Cash' }));
    const r = await row(saman);
    expect(r).toMatchObject({ allowanceTotal: 1000, allowancesPaid: 1000 });
    expect(calcNetSalary(r).net).toBe(before);
    // A Manager is held to what is due.
    signInAs(u.manager);
    fails(await recordAllowancePayment({ staffId: ruwan, allowanceId: meal.id, month, date: isoDate(), amount: 900, method: 'Cash' }), /Only Rs\. 800\.00/);
    signInAs(u.admin);

    // More days worked later keep accruing; once past what was paid, the rest is due again.
    for (const d of [5, 6, 7, 8]) ok(await mark(day(d), 'Present', null));
    expect((await row(saman)).allowances).toMatchObject([{ name: 'Meal', amount: 1650, days: 5.5, paid: 1000 }]);
  });
});
