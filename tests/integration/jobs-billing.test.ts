import { beforeEach, describe, expect, it } from 'vitest';
import { addLaborToJob, addPartToJob, createJobCard, deleteJobCard, removeJobItem, saveJobItems, updateJobCard, updateJobStatus } from '@/actions/jobs';
import { createInvoice, getUnpaidInvoices, recordCreditPayment, reverseInvoicePaymentAction, updateJobInvoice } from '@/actions/billing';
import { addBank, deleteBankTransaction } from '@/actions/bank';
import { getBankTransactions, getBanks, getCashOpening, getPayroll } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { execute, query } from '@/lib/db';
import { getJobInvoicePartLines, saveJobPartEmployees } from '@/actions/parts-incentive';
import { getCompletedJobReminder, saveCompletedJobReminder } from '@/actions/completed-job';
import type { LineItem } from '@/lib/types';
import { addPartFixture, addStaffFixture, fails, ok, one, resetDb, signInAs, stockOf, tomorrow, type TestUsers } from './helpers';

let u: TestUsers;
let partId: number;
let staffId: number;

beforeEach(async () => {
  u = await resetDb();
  signInAs(u.manager);
  partId = await addPartFixture('Engine Oil 1L', 2500, 10);
  staffId = await addStaffFixture('Saman Kumara');
});

/** Opens a job card that also registers a new walk-in customer and bike. */
async function openJob() {
  ok(
    await createJobCard({
      customerId: 0,
      newCustomer: { name: 'Nuwan Jayasinghe', phone: '0712223344' },
      bikeId: 0,
      newBike: { plateNumber: 'wpbaa4821', makeModel: 'Bajaj Pulsar NS200' },
      odometerIn: 20500,
      serviceTypes: 'Full Service, Oil Change',
      reportedIssues: 'Chain noise',
    }),
  );
  return one<{ id: number; customerId: number; bikeId: number; num: string }>(
    'SELECT id, customer_id AS customerId, bike_id AS bikeId, job_number AS num FROM job_cards ORDER BY id DESC LIMIT 1',
  );
}
const invoice = () =>
  one<{ id: number; num: string; subtotal: number; discount: number; total: number; paid: number; status: string; method: string }>(
    `SELECT id, invoice_number AS num, subtotal, discount, total_amount AS total, paid_amount AS paid, status, payment_method AS method FROM invoices ORDER BY id DESC LIMIT 1`,
  );
const jobItems = (jobId: number) =>
  query<LineItem & { id: number }>(
    `SELECT id, item_type AS type, part_id AS partId, staff_id AS staffId, description AS name, quantity AS qty, unit_price AS unitPrice, discount
     FROM job_card_items WHERE job_card_id = ? ORDER BY id`,
    [jobId],
  );

describe('job cards', () => {
  it('opens a job card with a new customer + bike and saves service types separately from notes', async () => {
    const job = await openJob();
    expect(job.num).toMatch(/^JOB-\d{4}-/);
    const row = await one<{ types: string; notes: string; status: string }>(
      'SELECT service_types AS types, reported_issues AS notes, status FROM job_cards WHERE id = ?',
      [job.id],
    );
    expect(row).toEqual({ types: 'Full Service, Oil Change', notes: 'Chain noise', status: 'Pending' });
    expect((await one<{ km: number }>('SELECT current_mileage AS km FROM bikes WHERE id = ?', [job.bikeId])).km).toBe(20500);
  });

  it('edits odometer / service types / notes and raises the bike mileage', async () => {
    const job = await openJob();
    ok(await updateJobCard(job.id, { odometerIn: 21000, serviceTypes: 'Brake Service', reportedIssues: 'Front brake soft' }));
    expect(await one('SELECT odometer_in AS km, service_types AS types FROM job_cards WHERE id = ?', [job.id])).toEqual({ km: 21000, types: 'Brake Service' });
    expect((await one<{ km: number }>('SELECT current_mileage AS km FROM bikes WHERE id = ?', [job.bikeId])).km).toBe(21000);
  });

  it('deletes a job card that has no invoice (with its items)', async () => {
    const job = await openJob();
    ok(await addPartToJob(job.id, partId, 1));
    ok(await deleteJobCard(job.id));
    expect(await query('SELECT id FROM job_cards')).toHaveLength(0);
    expect(await query('SELECT id FROM job_card_items')).toHaveLength(0);
  });

  it('Mechanic may edit job cards but not delete them or bill', async () => {
    const job = await openJob();
    signInAs(u.mechanic);
    ok(await updateJobStatus(job.id, 'In Progress'));
    fails(await deleteJobCard(job.id), /"Delete" privilege/);
    fails(await createInvoice({ jobCardId: job.id, customerId: job.customerId, bikeId: job.bikeId, discount: 0, payments: [] }), /privilege/);
  });

  it('only an Admin can set or change the Completed status', async () => {
    const job = await openJob();
    fails(await updateJobStatus(job.id, 'Completed'), /Only an Admin/);
    ok(await updateJobStatus(job.id, 'Ready for Pickup'));
    signInAs(u.admin);
    ok(await updateJobStatus(job.id, 'Completed'));
    signInAs(u.manager);
    fails(await updateJobStatus(job.id, 'In Progress'), /only an Admin/);
    signInAs(u.admin);
    ok(await updateJobStatus(job.id, 'In Progress'));
  });
});

describe('saving items from the invoice form', () => {
  it('Save keeps the items on the job card without issuing an invoice or touching stock', async () => {
    const job = await openJob();
    ok(
      await saveJobItems(job.id, [
        { type: 'part', partId, staffId: null, name: 'Engine Oil 1L', qty: 2, unitPrice: 2400, discount: 100 },
        { type: 'labor', partId: null, staffId, name: 'Saman Kumara', qty: 1, unitPrice: 1500, discount: 0 },
      ]),
    );
    const items = await jobItems(job.id);
    expect(items.map((i) => [i.type, i.qty, Number(i.unitPrice), Number(i.discount)])).toEqual([
      ['part', 2, 2400, 100],
      ['labor', 1, 1500, 0],
    ]);
    expect(await query('SELECT id FROM invoices')).toHaveLength(0);
    expect(await stockOf(partId)).toBe(10);

    ok(await saveJobItems(job.id, [{ type: 'part', partId, staffId: null, name: 'Engine Oil 1L', qty: 1, unitPrice: 2500, discount: 0 }]));
    expect(await jobItems(job.id)).toHaveLength(1);
  });
});

describe('invoicing a job card', () => {
  async function billedJob() {
    const job = await openJob();
    ok(await addPartToJob(job.id, partId, 2)); // 2 × 2,500
    ok(await addLaborToJob(job.id, staffId, 1500));
    ok(await createInvoice({ jobCardId: job.id, customerId: job.customerId, bikeId: job.bikeId, discount: 500, payments: [{ method: 'Cash', amount: 3000 }] }));
    return job;
  }

  it('issues the invoice: totals, part payment → credit, stock deducted, job Completed, cash recorded', async () => {
    const job = await billedJob();
    expect(await invoice()).toMatchObject({ subtotal: 6500, discount: 500, total: 6000, paid: 3000, status: 'Partial Credit', method: 'Credit' });
    expect(await stockOf(partId)).toBe(8);
    expect((await one<{ status: string }>('SELECT status FROM job_cards WHERE id = ?', [job.id])).status).toBe('Completed');
    expect(await getCashOpening(tomorrow())).toBe(3000);
  });

  it('sets the next service reminder with the chosen service types and km', async () => {
    const job = await openJob();
    ok(await addLaborToJob(job.id, staffId, 1500));
    const date = isoDate(90);
    ok(
      await createInvoice({
        jobCardId: job.id,
        customerId: job.customerId,
        bikeId: job.bikeId,
        discount: 0,
        payments: [{ method: 'Cash', amount: 1500 }],
        reminderDate: date,
        reminderServices: 'Full Service, Oil Change',
        nextServiceKm: 23000,
      }),
    );
    const r = await one<{ date: string; note: string; status: string }>('SELECT reminder_date AS date, note, status FROM service_reminders WHERE bike_id = ?', [
      job.bikeId,
    ]);
    expect(r).toEqual({ date, note: 'Full Service, Oil Change — next service at 23,000 km', status: 'Pending' });
  });

  it('a Completed job can still change or remove its next service reminder and km (one reminder, linked to the invoice)', async () => {
    const job = await openJob();
    ok(await addLaborToJob(job.id, staffId, 1500));
    ok(
      await createInvoice({
        jobCardId: job.id,
        customerId: job.customerId,
        bikeId: job.bikeId,
        discount: 0,
        payments: [{ method: 'Cash', amount: 1500 }],
        reminderDate: isoDate(90),
        reminderServices: 'Full Service',
        nextServiceKm: 23000,
      }),
    );
    expect(await getCompletedJobReminder(job.id)).toEqual({ date: isoDate(90), services: ['Full Service'], nextServiceKm: 23000 });

    ok(await saveCompletedJobReminder(job.id, { reminderDate: isoDate(60), services: 'Oil Change, Brake Service', nextServiceKm: 22000 }));
    const rows = await query<{ date: string; note: string; invoiceId: number }>(
      'SELECT reminder_date AS date, note, invoice_id AS invoiceId FROM service_reminders WHERE bike_id = ?',
      [job.bikeId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: isoDate(60), note: 'Oil Change, Brake Service — next service at 22,000 km' });
    expect((await one<{ km: number }>('SELECT next_service_km AS km FROM invoices')).km).toBe(22000);
    expect((await one<{ status: string }>('SELECT status FROM job_cards WHERE id = ?', [job.id])).status).toBe('Completed');

    ok(await saveCompletedJobReminder(job.id, { reminderDate: null, services: '', nextServiceKm: 22000 }));
    expect(await query('SELECT id FROM service_reminders WHERE bike_id = ?', [job.bikeId])).toHaveLength(0);
    expect(await getCompletedJobReminder(job.id)).toEqual({ date: null, services: [], nextServiceKm: 22000 });

    // Set again where there was none.
    ok(await saveCompletedJobReminder(job.id, { reminderDate: isoDate(30), services: '', nextServiceKm: null }));
    expect((await getCompletedJobReminder(job.id)).date).toBe(isoDate(30));
  });

  it('out-of-stock parts cannot be billed, nor more than is in stock (also when re-issuing)', async () => {
    const job = await openJob();
    const empty = await addPartFixture('Air Filter', 1450, 0);
    ok(await addPartToJob(job.id, empty, 1)); // a job card may list it (with a warning) …
    const bill = () =>
      createInvoice({ jobCardId: job.id, customerId: job.customerId, bikeId: job.bikeId, discount: 0, payments: [{ method: 'Cash', amount: 1450 }] });
    fails(await bill(), /Air Filter is out of stock/); // … but it can't be invoiced
    expect(await query('SELECT id FROM invoices')).toHaveLength(0);

    const items = (await jobItems(job.id)).filter((i) => i.partId !== empty).map(({ id: _id, ...i }) => i);
    ok(await saveJobItems(job.id, [...items, { type: 'part', partId, staffId: null, name: 'Engine Oil 1L', qty: 11, unitPrice: 2500, discount: 0 }]));
    fails(
      await createInvoice({ jobCardId: job.id, customerId: job.customerId, bikeId: job.bikeId, discount: 0, payments: [{ method: 'Cash', amount: 27500 }] }),
      /Only 10 of Engine Oil 1L/,
    );
    ok(await saveJobItems(job.id, [{ type: 'part', partId, staffId: null, name: 'Engine Oil 1L', qty: 10, unitPrice: 2500, discount: 0 }]));
    ok(await createInvoice({ jobCardId: job.id, customerId: job.customerId, bikeId: job.bikeId, discount: 0, payments: [{ method: 'Cash', amount: 25000 }] }));
    expect(await stockOf(partId)).toBe(0);

    // Reopened: adding one more oil (none left) is refused.
    signInAs(u.admin); // only an Admin can reopen a Completed job
    ok(await updateJobStatus(job.id, 'In Progress'));
    fails(await addPartToJob(job.id, partId, 1), /out of stock/);
  });

  it('cannot invoice the same job twice, or delete an invoiced job', async () => {
    const job = await billedJob();
    fails(await createInvoice({ jobCardId: job.id, customerId: job.customerId, bikeId: job.bikeId, discount: 0, payments: [] }), /already been invoiced/);
    fails(await deleteJobCard(job.id), /invoiced/);
  });

  it('locks an invoiced + Completed job card', async () => {
    const job = await billedJob();
    fails(await addPartToJob(job.id, partId, 1), /invoiced and Completed/);
  });

  it('reopening (status back to In Progress) lets items be added and updates the SAME invoice and stock', async () => {
    const job = await billedJob();
    const before = await invoice();
    signInAs(u.admin); // only an Admin can reopen a Completed job
    ok(await updateJobStatus(job.id, 'In Progress'));

    ok(await addPartToJob(job.id, partId, 1)); // +2,500
    let inv = await invoice();
    expect(inv.num).toBe(before.num);
    expect(inv).toMatchObject({ subtotal: 9000, total: 8500, paid: 3000, status: 'Partial Credit' });
    expect(await stockOf(partId)).toBe(7);

    const added = (await jobItems(job.id)).at(-1)!;
    ok(await removeJobItem(added.id));
    inv = await invoice();
    expect(inv.total).toBe(6000);
    expect(await stockOf(partId)).toBe(8); // returned to stock
    expect(await query('SELECT id FROM invoices')).toHaveLength(1);
  });

  it('refuses to bring the bill below what was already paid', async () => {
    const job = await billedJob();
    signInAs(u.admin); // only an Admin can reopen a Completed job
    ok(await updateJobStatus(job.id, 'In Progress'));
    const items = await jobItems(job.id);
    ok(await removeJobItem(items[1].id)); // labour off: total 4,500 ≥ 3,000 paid
    const part = (await jobItems(job.id))[0];
    fails(await removeJobItem(part.id), /already paid/); // would be 0 < 3,000
  });

  it('Update Invoice re-issues with new items, discount and a payment for the balance', async () => {
    const job = await billedJob();
    const before = await invoice();
    signInAs(u.admin); // only an Admin can reopen a Completed job
    ok(await updateJobStatus(job.id, 'In Progress'));
    const items = (await jobItems(job.id)).map(({ id: _id, ...i }) => i);
    items.push({ type: 'labor', partId: null, staffId, name: 'Saman Kumara', qty: 1, unitPrice: 1000, discount: 0 });
    // subtotal 7,500 − discount 0 = 7,500; already paid 3,000 → pay 4,500 by card
    ok(await updateJobInvoice({ jobCardId: job.id, items, discount: 0, payments: [{ method: 'Card', amount: 4500 }], nextServiceKm: 23000 }));
    const inv = await invoice();
    expect(inv).toMatchObject({ num: before.num, subtotal: 7500, discount: 0, total: 7500, paid: 7500, status: 'Paid', method: 'Split' });
    expect((await one<{ status: string }>('SELECT status FROM job_cards WHERE id = ?', [job.id])).status).toBe('Completed');
    expect((await one<{ km: number }>('SELECT next_service_km AS km FROM invoices')).km).toBe(23000);
    expect(await getCashOpening(tomorrow())).toBe(3000); // the card payment is not cash
  });

  it('keeps the employee entered (by Employee No.) on a part line, without adding it to their labour pay', async () => {
    const job = await billedJob();
    signInAs(u.admin); // only an Admin can reopen a Completed job
    ok(await updateJobStatus(job.id, 'In Progress'));
    const items = (await jobItems(job.id)).map(({ id: _id, ...i }) => (i.type === 'part' ? { ...i, staffId } : i));
    ok(await updateJobInvoice({ jobCardId: job.id, items, discount: 500, payments: [] }));
    const part = await one<{ staffId: number | null }>("SELECT staff_id AS staffId FROM invoice_items WHERE item_type = 'part'");
    expect(part.staffId).toBe(staffId);
    const pay = (await getPayroll(isoDate().slice(0, 7))).find((r) => r.staffId === staffId);
    expect(pay?.laborEarnings).toBe(1500); // only the labour line, not the 5,000 part line
  });

  it('a Completed invoiced job can still change the Employee No. on its parts (job card line follows), nothing else', async () => {
    const job = await billedJob();
    await execute("UPDATE staff SET employee_no = 'EMP-007' WHERE id = ?", [staffId]);
    const [line] = await getJobInvoicePartLines(job.id);
    expect(line).toMatchObject({ name: 'Engine Oil 1L', qty: 2, employeeNo: null });
    fails(await saveJobPartEmployees(job.id, [{ lineId: line.lineId, employeeNo: 'EMP-404' }]), /No current employee/);
    ok(await saveJobPartEmployees(job.id, [{ lineId: line.lineId, employeeNo: 'emp-007' }]));
    expect((await getJobInvoicePartLines(job.id))[0].employeeNo).toBe('EMP-007');
    const jobPart = await one<{ staffId: number }>("SELECT staff_id AS staffId FROM job_card_items WHERE job_card_id = ? AND item_type = 'part'", [job.id]);
    expect(jobPart.staffId).toBe(staffId);
    expect(await invoice()).toMatchObject({ subtotal: 6500, total: 6000, paid: 3000 }); // bill unchanged
    // A line from another invoice can't be changed through this job.
    const inv2 = (
      await execute(
        "INSERT INTO invoices (invoice_number, invoice_date, due_date, subtotal, total_amount, payment_method) VALUES ('INV-X-1', CURDATE(), CURDATE(), 1, 1, 'Cash')",
      )
    ).insertId;
    const otherLine = (
      await execute("INSERT INTO invoice_items (invoice_id, item_type, part_id, description, quantity, unit_price) VALUES (?, 'part', ?, 'Oil', 1, 1)", [
        inv2,
        partId,
      ])
    ).insertId;
    fails(await saveJobPartEmployees(job.id, [{ lineId: otherLine, employeeNo: 'EMP-007' }]), /no longer exists/);
  });

  it('Update Invoice is refused while the job is still Completed', async () => {
    const job = await billedJob();
    const items = (await jobItems(job.id)).map(({ id: _id, ...i }) => i);
    fails(await updateJobInvoice({ jobCardId: job.id, items, discount: 0, payments: [] }), /Completed/);
  });

  it("lists a customer's unpaid credit bills (for the warning on a new job card) until they are paid", async () => {
    const job = await billedJob();
    const unpaid = await getUnpaidInvoices(job.customerId);
    expect(unpaid.map((i) => [i.totalAmount, i.paidAmount])).toEqual([[6000, 3000]]);
    ok(await recordCreditPayment(unpaid[0].id, { payments: [{ method: 'Cash', amount: 3000 }] }));
    expect(await getUnpaidInvoices(job.customerId)).toHaveLength(0);
  });

  it('records credit installments and refuses overpayment', async () => {
    await billedJob();
    const inv = await invoice();
    fails(await recordCreditPayment(inv.id, { payments: [{ method: 'Cash', amount: 5000 }] }), /exceed/);
    ok(await recordCreditPayment(inv.id, { payments: [{ method: 'Bank Transfer', amount: 1000 }] }));
    expect(await invoice()).toMatchObject({ paid: 4000, status: 'Partial Credit' });
    ok(await recordCreditPayment(inv.id, { payments: [{ method: 'Cash', amount: 2000 }] }));
    expect(await invoice()).toMatchObject({ paid: 6000, status: 'Paid' });
    expect(await getCashOpening(tomorrow())).toBe(5000); // 3,000 + 2,000 cash (bank not counted)
    fails(await recordCreditPayment(inv.id, { payments: [{ method: 'Cash', amount: 1 }] }), /already fully paid/);
  });
});

describe('invoice payments into a bank → Bank Ledger', () => {
  const bankTxns = () =>
    query<{ bankId: number; type: string; amount: number; description: string; paymentId: number }>(
      'SELECT bank_id AS bankId, txn_type AS type, amount, description, invoice_payment_id AS paymentId FROM bank_transactions ORDER BY id',
    );
  const bankBalance = async (bankId: number) => (await getBanks()).find((b) => b.id === bankId)!.balance;

  async function setup() {
    ok(await addBank({ name: 'BOC', accountNo: '8678766' }));
    ok(await addBank({ name: 'RDB' }));
    const banks = await getBanks();
    const job = await openJob();
    ok(await addPartToJob(job.id, partId, 2)); // 5,000
    ok(await addLaborToJob(job.id, staffId, 1500)); // 6,500
    return { job, boc: banks.find((b) => b.name === 'BOC')!.id, rdb: banks.find((b) => b.name === 'RDB')!.id };
  }

  it('records a bank payment at invoicing (full or part) as one credit in that bank, dated, with the invoice no.', async () => {
    const { job, boc } = await setup();
    // Bank Transfer must say which bank once banks exist.
    fails(
      await createInvoice({
        jobCardId: job.id,
        customerId: job.customerId,
        bikeId: job.bikeId,
        discount: 0,
        payments: [{ method: 'Bank Transfer', amount: 2000 }],
      }),
      /Pick the bank/,
    );
    ok(
      await createInvoice({
        jobCardId: job.id,
        customerId: job.customerId,
        bikeId: job.bikeId,
        discount: 0,
        payments: [
          { method: 'Bank Transfer', amount: 2000, bankId: boc },
          { method: 'Cash', amount: 1000, bankId: boc }, // cash never goes to a bank
          { method: 'Card', amount: 500 }, // card without a bank: not in the Bank Ledger
        ],
      }),
    );
    const inv = await invoice();
    expect(inv).toMatchObject({ paid: 3500, status: 'Partial Credit' });
    const txns = await bankTxns();
    expect(txns).toHaveLength(1);
    expect(txns[0]).toMatchObject({ bankId: boc, type: 'Deposit', amount: 2000, description: `${inv.num} — Nuwan Jayasinghe (Bank Transfer)` });
    expect(await bankBalance(boc)).toBe(2000);
    const ledger = (await getBankTransactions())[0];
    expect(ledger).toMatchObject({ invoiceNumber: inv.num, date: isoDate() });
    expect(await getCashOpening(tomorrow())).toBe(1000);
  });

  it('credit installments and re-issued bills add only the new payment — never a duplicate entry', async () => {
    const { job, boc, rdb } = await setup();
    ok(
      await createInvoice({
        jobCardId: job.id,
        customerId: job.customerId,
        bikeId: job.bikeId,
        discount: 0,
        payments: [{ method: 'Card', amount: 1000, bankId: boc }],
      }),
    );
    const inv = await invoice();
    ok(await recordCreditPayment(inv.id, { payments: [{ method: 'Bank Transfer', amount: 1500, bankId: rdb }] }));
    // Re-issue the bill (same items) with no new payment: the Bank Ledger is unchanged.
    signInAs(u.admin);
    ok(await updateJobStatus(job.id, 'In Progress'));
    const items = (await jobItems(job.id)).map(({ id: _id, ...i }) => i);
    ok(await updateJobInvoice({ jobCardId: job.id, items, discount: 0, payments: [] }));
    expect(await bankTxns()).toHaveLength(2);
    // Re-issue again taking the rest by bank transfer: exactly one more entry.
    ok(await updateJobStatus(job.id, 'In Progress'));
    ok(await updateJobInvoice({ jobCardId: job.id, items, discount: 0, payments: [{ method: 'Bank Transfer', amount: 4000, bankId: boc }] }));
    expect((await bankTxns()).map((t) => [t.bankId, t.amount])).toEqual([
      [boc, 1000],
      [rdb, 1500],
      [boc, 4000],
    ]);
    expect(await invoice()).toMatchObject({ paid: 6500, status: 'Paid' });
    expect(await bankBalance(boc)).toBe(5000);
    expect(await bankBalance(rdb)).toBe(1500);
    // The database refuses a second ledger entry for the same payment.
    const [{ paymentId }] = await bankTxns();
    await expect(
      execute(
        `INSERT INTO bank_transactions (bank_id, txn_date, txn_type, amount, description, invoice_payment_id) VALUES (?, CURDATE(), 'Deposit', 1, 'dup', ?)`,
        [boc, paymentId],
      ),
    ).rejects.toThrow(/Duplicate/);
  });

  it('reversing a bank payment (from the invoice or the Bank Ledger) removes its entry and puts the amount back on credit', async () => {
    const { job, boc } = await setup();
    ok(
      await createInvoice({
        jobCardId: job.id,
        customerId: job.customerId,
        bikeId: job.bikeId,
        discount: 0,
        payments: [
          { method: 'Bank Transfer', amount: 6000, bankId: boc },
          { method: 'Cash', amount: 500 },
        ],
      }),
    );
    expect(await invoice()).toMatchObject({ paid: 6500, status: 'Paid', method: 'Split' });
    const pays = await query<{ id: number; method: string }>('SELECT id, payment_method AS method FROM invoice_payments ORDER BY id');

    // From the invoice's payment history: reverse the cash → it leaves the Cash Ledger, the bank is untouched.
    ok(await reverseInvoicePaymentAction(pays.find((p) => p.method === 'Cash')!.id));
    expect(await invoice()).toMatchObject({ paid: 6000, status: 'Partial Credit', method: 'Credit' });
    expect(await getCashOpening(tomorrow())).toBe(0);
    expect(await bankBalance(boc)).toBe(6000);

    // From the Bank Ledger: deleting the entry reverses the bank payment on the invoice.
    const [entry] = await getBankTransactions();
    signInAs(u.cashier); // no Bank Ledger delete privilege
    fails(await deleteBankTransaction(entry.id), /privilege/);
    signInAs(u.manager);
    ok(await deleteBankTransaction(entry.id));
    expect(await bankTxns()).toHaveLength(0);
    expect(await bankBalance(boc)).toBe(0);
    expect(await invoice()).toMatchObject({ paid: 0, status: 'Unpaid Credit' });
    expect(await query('SELECT id FROM invoice_payments')).toHaveLength(0);
    fails(await reverseInvoicePaymentAction(pays[0].id), /not found/);
  });
});
