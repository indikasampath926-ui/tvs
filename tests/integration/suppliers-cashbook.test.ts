import { beforeEach, describe, expect, it } from 'vitest';
import {
  createPurchaseInvoice,
  deletePurchaseInvoice,
  deleteSupplierPayment,
  recordSupplierPayment,
  setChequeStatus,
  updatePurchaseInvoice,
} from '@/actions/purchases';
import { execute } from '@/lib/db';
import { addExpense, handOverCash } from '@/actions/expenses';
import { addBank, deleteBankTransaction } from '@/actions/bank';
import { getBankTransactions, getBanks, getCashMovements, getCashOpening, getPurchaseInvoices } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { addPartFixture, addSupplierFixture, fails, ok, one, resetDb, signInAs, stockOf, today, tomorrow, type TestUsers } from './helpers';

let u: TestUsers;
let supplierId: number;
let partId: number;
/** BOC, opening balance Rs 20,000 — Bank Transfer / Cheque payments are paid from it. */
let bankId: number;

beforeEach(async () => {
  u = await resetDb();
  signInAs(u.manager);
  supplierId = await addSupplierFixture('Lanka Spares');
  partId = await addPartFixture('Brake Pad Set', 3500, 0, 0);
  // Start the day with Rs 10,000 cash in hand.
  ok(await addExpense({ date: today(), category: 'Cash In / Top-up', description: 'Float', amount: 10000, payType: 'Cash' }));
  ok(await addBank({ name: 'BOC', openingBalance: 20000 }));
  bankId = (await getBanks())[0].id;
});

const cashInHand = () => getCashOpening(tomorrow());
const bill = () =>
  one<{ id: number; total: number; paid: number; status: string; paidDate: string | null; dueDate: string | null }>(
    'SELECT id, total, paid_amount AS paid, status, paid_date AS paidDate, due_date AS dueDate FROM purchase_invoices ORDER BY id DESC LIMIT 1',
  );
const creditBill = () =>
  createPurchaseInvoice({
    supplierId,
    billNo: 'LS-101',
    billDate: today(),
    creditDays: 30,
    items: [{ partId, qty: 5, unitCost: 1000 }],
    paymentType: 'Credit',
  });

describe('supplier credit bills', () => {
  it('adds stock, sets cost price and starts unpaid with a due date', async () => {
    ok(await creditBill());
    expect(await stockOf(partId)).toBe(5);
    expect((await one<{ cost: number }>('SELECT cost_price AS cost FROM inventory_parts WHERE id = ?', [partId])).cost).toBe(1000);
    expect(await bill()).toMatchObject({ total: 5000, paid: 0, status: 'Pending', paidDate: null, dueDate: isoDate(30) });
    expect(await cashInHand()).toBe(10000); // nothing paid yet
  });

  it('the Unit Price on the line (unit cost + profit margin) becomes the selling price; left alone when not sent', async () => {
    ok(await createPurchaseInvoice({ supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 1000, sellingPrice: 1250 }], paymentType: 'Credit' }));
    expect(await one<{ cost: number; sell: number }>('SELECT cost_price AS cost, selling_price AS sell FROM inventory_parts WHERE id = ?', [partId])).toEqual({
      cost: 1000,
      sell: 1250,
    });
    ok(
      await createPurchaseInvoice({
        supplierId,
        billDate: today(),
        items: [{ newPart: { sku: 'NEW-1', name: 'Brake Cable', category: 'Brakes', sellingPrice: 600 }, qty: 3, unitCost: 400, sellingPrice: 600 }],
        paymentType: 'Credit',
      }),
    );
    expect(await one<{ sell: number; stock: number }>("SELECT selling_price AS sell, stock_qty AS stock FROM inventory_parts WHERE sku = 'NEW-1'")).toEqual({
      sell: 600,
      stock: 3,
    });
    ok(await creditBill()); // no sellingPrice → unchanged
    expect((await one<{ sell: number }>('SELECT selling_price AS sell FROM inventory_parts WHERE id = ?', [partId])).sell).toBe(1250);
  });

  it('part payment in cash → Part paid, and the Cashbook goes down that day', async () => {
    ok(await creditBill());
    const b = await bill();
    ok(await recordSupplierPayment(b.id, { amount: 2000, method: 'Cash', date: today() }));
    expect(await bill()).toMatchObject({ paid: 2000, status: 'In Progress', paidDate: null });
    expect(await cashInHand()).toBe(8000);
    const moves = await getCashMovements(today().slice(0, 7));
    expect(moves.find((m) => m.category === 'Supplier Payment')).toMatchObject({ cashOut: 2000, description: expect.stringContaining('part payment') });
  });

  it('bank / cheque payments settle the bill without touching cash in hand', async () => {
    ok(await creditBill());
    const b = await bill();
    ok(await recordSupplierPayment(b.id, { amount: 2000, method: 'Cash', date: today() }));
    ok(await recordSupplierPayment(b.id, { amount: 3000, method: 'Bank Transfer', date: today(), bankId }));
    expect(await bill()).toMatchObject({ paid: 5000, status: 'Done', paidDate: today() });
    expect(await cashInHand()).toBe(8000);
    fails(await recordSupplierPayment(b.id, { amount: 1, method: 'Cash', date: today() }), /already fully paid/);
  });

  it('a Bank Transfer / Cheque payment is a Bank Ledger withdrawal, removed with the payment (or removing the payment from the ledger)', async () => {
    ok(await creditBill()); // 5,000
    const b = await bill();
    fails(await recordSupplierPayment(b.id, { amount: 1000, method: 'Bank Transfer', date: today() }), /Pick the bank/);
    // More than the bank holds is allowed — HNB (100) is overdrawn to −400; removing the payment puts it back.
    const hnb = await addSmallBank();
    ok(await recordSupplierPayment(b.id, { amount: 500, method: 'Cheque', chequeNo: 'C-9', date: today(), bankId: hnb.id }));
    expect((await getBanks()).find((x) => x.id === hnb.id)!.balance).toBe(-400);
    ok(await deleteSupplierPayment((await getPurchaseInvoices()).find((x) => x.id === b.id)!.payments[0].id));
    expect((await getBanks()).find((x) => x.id === hnb.id)!.balance).toBe(100);
    ok(await recordSupplierPayment(b.id, { amount: 3000, method: 'Bank Transfer', date: today(), bankId }));
    ok(await recordSupplierPayment(b.id, { amount: 2000, method: 'Cheque', chequeNo: 'C-1', date: today(), bankId }));
    expect(await bill()).toMatchObject({ paid: 5000, status: 'Done' });
    const boc = async () => (await getBanks()).find((x) => x.id === bankId)!;
    expect((await boc()).balance).toBe(15000);
    expect(await cashInHand()).toBe(10000); // cash in hand untouched
    const txns = (await getBankTransactions()).filter((t) => t.bankId === bankId);
    expect(txns).toHaveLength(2);
    for (const t of txns) expect(t).toMatchObject({ type: 'Withdrawal', category: 'Supplier Payment', categoryKind: 'expense' });
    expect(txns.every((t) => t.purchasePaymentId)).toBe(true);
    const pays = (await getPurchaseInvoices()).find((x) => x.id === b.id)!.payments;
    expect(pays.map((p) => p.bankName)).toEqual(['BOC', 'BOC']);

    // Removing the payment on the bill takes its withdrawal off the Bank Ledger.
    ok(await deleteSupplierPayment(pays.find((p) => p.method === 'Cheque')!.id));
    expect((await boc()).balance).toBe(17000);
    expect(await bill()).toMatchObject({ paid: 3000, status: 'In Progress' });
    // Deleting the withdrawal in the Bank Ledger removes the payment from the bill.
    const [t] = (await getBankTransactions()).filter((x) => x.bankId === bankId);
    ok(await deleteBankTransaction(t.id));
    expect(await bill()).toMatchObject({ paid: 0, status: 'Pending' });
    expect((await boc()).balance).toBe(20000);

    // Deleting the bill removes its bank withdrawals too.
    ok(await recordSupplierPayment(b.id, { amount: 1500, method: 'Bank Transfer', date: today(), bankId }));
    ok(await deletePurchaseInvoice(b.id));
    expect((await getBankTransactions()).filter((x) => x.bankId === bankId)).toHaveLength(0);
    expect((await boc()).balance).toBe(20000);
  });

  it('validates amount, date and cheque number', async () => {
    ok(await creditBill());
    const b = await bill();
    fails(await recordSupplierPayment(b.id, { amount: 6000, method: 'Cash', date: today() }), /more than the balance/);
    fails(await recordSupplierPayment(b.id, { amount: 0, method: 'Cash', date: today() }), /at least/);
    fails(await recordSupplierPayment(b.id, { amount: 100, method: 'Cash', date: isoDate(1) }), /future/);
    fails(await recordSupplierPayment(b.id, { amount: 100, method: 'Cheque', date: today() }), /Cheque no is required/);
    ok(await recordSupplierPayment(b.id, { amount: 100, method: 'Cheque', date: today(), chequeNo: '004512', bankId }));
  });

  it('removing a payment puts the balance and the cash back', async () => {
    ok(await creditBill());
    const b = await bill();
    ok(await recordSupplierPayment(b.id, { amount: 5000, method: 'Cash', date: today() }));
    expect(await bill()).toMatchObject({ status: 'Done' });
    expect(await cashInHand()).toBe(5000);
    const [p] = (await getPurchaseInvoices()).find((x) => x.id === b.id)!.payments;
    ok(await deleteSupplierPayment(p.id));
    expect(await bill()).toMatchObject({ paid: 0, status: 'Pending', paidDate: null });
    expect(await cashInHand()).toBe(10000);
  });

  it('a payment dated yesterday changes yesterday’s closing / today’s opening', async () => {
    ok(await creditBill());
    const b = await bill();
    ok(await recordSupplierPayment(b.id, { amount: 1000, method: 'Cash', date: isoDate(-1) }));
    expect(await getCashOpening(today())).toBe(-1000); // the float was added today
    expect(await cashInHand()).toBe(9000);
  });

  it('paying suppliers needs the Edit privilege on Spare Parts & Supplier Bills', async () => {
    ok(await creditBill());
    const b = await bill();
    signInAs(u.cashier);
    fails(await recordSupplierPayment(b.id, { amount: 100, method: 'Cash', date: today() }), /"Edit" privilege/);
  });
});

describe('cash supplier bills and the Cashbook', () => {
  it('a cash bill is paid on the bill date and its payment cannot be removed', async () => {
    ok(await createPurchaseInvoice({ supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 750 }], paymentType: 'Cash' }));
    expect(await bill()).toMatchObject({ total: 1500, paid: 1500, status: 'Done', paidDate: today() });
    expect(await cashInHand()).toBe(8500);
    const b = await bill();
    const [p] = (await getPurchaseInvoices()).find((x) => x.id === b.id)!.payments;
    expect(p).toMatchObject({ method: 'Cash', amount: 1500 });
    fails(await deleteSupplierPayment(p.id), /cash bill/);
  });

  it('expenses reduce cash; due expenses only when settled', async () => {
    ok(await addExpense({ date: today(), category: 'Expense', description: 'Tea', amount: 400, payType: 'Cash' }));
    ok(await addExpense({ date: today(), category: 'Expense', description: 'Electricity', amount: 6000, payType: 'Due', dueDate: isoDate(5) }));
    expect(await cashInHand()).toBe(9600);
  });

  it('description is optional: an empty one is saved as the category name', async () => {
    ok(await addExpense({ date: today(), category: 'Expense', description: '', amount: 33, payType: 'Cash' }));
    expect((await one<{ d: string }>('SELECT description AS d FROM expenses WHERE amount = 33')).d).toBe('Expense');
    expect(await cashInHand()).toBe(9967);
  });

  it('Hand Over Cash brings cash in hand to zero, and cannot run twice', async () => {
    ok(await creditBill());
    ok(await recordSupplierPayment((await bill()).id, { amount: 2500, method: 'Cash', date: today() }));
    ok(await handOverCash({ date: today(), note: 'to owner' }));
    const h = await one<{ amount: number }>(`SELECT amount FROM expenses WHERE category = 'Cash Handover'`);
    expect(h.amount).toBe(7500);
    expect(await cashInHand()).toBe(0);
    fails(await handOverCash({ date: today() }), /no cash in hand/);
  });
});

describe('editing and deleting supplier invoices', () => {
  it('edit: stock moves by the difference, totals and the cash bill payment follow', async () => {
    ok(await createPurchaseInvoice({ supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 750 }], paymentType: 'Cash' }));
    const b = await bill();
    ok(await updatePurchaseInvoice(b.id, { supplierId, billNo: 'X1', billDate: today(), items: [{ partId, qty: 3, unitCost: 700 }], paymentType: 'Cash' }));
    expect(await stockOf(partId)).toBe(3);
    expect(await bill()).toMatchObject({ id: b.id, total: 2100, paid: 2100, status: 'Done' });
    expect(await cashInHand()).toBe(7900);
  });

  it('edit cash → credit removes the automatic cash payment; credit keeps its payments and checks the total', async () => {
    ok(await createPurchaseInvoice({ supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 750 }], paymentType: 'Cash' }));
    const b = await bill();
    ok(await updatePurchaseInvoice(b.id, { supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 750 }], paymentType: 'Credit' }));
    expect(await bill()).toMatchObject({ total: 1500, paid: 0, status: 'Pending' });
    expect(await cashInHand()).toBe(10000);
    ok(await recordSupplierPayment(b.id, { amount: 1000, method: 'Bank Transfer', date: today(), bankId }));
    fails(
      await updatePurchaseInvoice(b.id, { supplierId, billDate: today(), items: [{ partId, qty: 1, unitCost: 500 }], paymentType: 'Credit' }),
      /already paid/,
    );
    fails(await updatePurchaseInvoice(b.id, { supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 750 }], paymentType: 'Cash' }), /payments/);
    expect(await stockOf(partId)).toBe(2); // failed edits change nothing
  });

  it('edit / delete are blocked when parts from the bill were already sold', async () => {
    ok(await creditBill()); // 5 in stock
    const b = await bill();
    await execute('UPDATE inventory_parts SET stock_qty = 1 WHERE id = ?', [partId]); // 4 sold
    fails(
      await updatePurchaseInvoice(b.id, { supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 1000 }], paymentType: 'Credit' }),
      /already sold/,
    );
    ok(await updatePurchaseInvoice(b.id, { supplierId, billDate: today(), items: [{ partId, qty: 4, unitCost: 1000 }], paymentType: 'Credit' }));
    expect(await stockOf(partId)).toBe(0);
    fails(await deletePurchaseInvoice(b.id), /already sold/);
  });

  it('delete: stock and the Cash Ledger go back', async () => {
    ok(await createPurchaseInvoice({ supplierId, billDate: today(), items: [{ partId, qty: 2, unitCost: 750 }], paymentType: 'Cash' }));
    const b = await bill();
    ok(await deletePurchaseInvoice(b.id));
    expect(await stockOf(partId)).toBe(0);
    expect(await cashInHand()).toBe(10000);
    expect((await one<{ n: number }>('SELECT COUNT(*) AS n FROM purchase_invoices')).n).toBe(0);
  });

  it('a cashier without edit rights cannot edit or delete', async () => {
    ok(await creditBill());
    const b = await bill();
    signInAs(u.cashier);
    fails(await deletePurchaseInvoice(b.id), /privilege/);
  });
});

describe('upcoming cheques', () => {
  it('a cheque starts Pending and can be marked Done (and back) without changing the bill', async () => {
    ok(
      await createPurchaseInvoice({
        supplierId,
        billDate: today(),
        items: [{ partId, qty: 1, unitCost: 300 }],
        paymentType: 'Cheque',
        chequeNo: '768878',
        dueDate: tomorrow(),
      }),
    );
    const b = await bill();
    const cheque = async () => (await getPurchaseInvoices()).find((x) => x.id === b.id)!;
    expect((await cheque()).chequeStatus).toBe('Pending');
    ok(await setChequeStatus('bill', b.id, 'Done'));
    expect((await cheque()).chequeStatus).toBe('Done');
    expect(await bill()).toMatchObject({ status: 'Pending', paid: 0 }); // bill payment is separate
    ok(await setChequeStatus('bill', b.id, 'Pending'));
    expect((await cheque()).chequeStatus).toBe('Pending');
  });

  it('cheque payments on a credit bill have their own status; non-cheques are refused', async () => {
    ok(await creditBill());
    const b = await bill();
    ok(await recordSupplierPayment(b.id, { amount: 1000, method: 'Cheque', chequeNo: 'C-1', date: today(), bankId }));
    const pay = (await cheque2(b.id)).payments[0];
    expect(pay.chequeStatus).toBe('Pending');
    ok(await setChequeStatus('payment', pay.id, 'Done'));
    expect((await cheque2(b.id)).payments[0].chequeStatus).toBe('Done');
    fails(await setChequeStatus('bill', b.id, 'Done'), /not found/); // a credit bill is not a cheque bill
    signInAs(u.cashier);
    fails(await setChequeStatus('payment', pay.id, 'Pending'), /privilege/);
  });
});

/** A second bank with only Rs 100 in it. */
async function addSmallBank() {
  ok(await addBank({ name: 'HNB', openingBalance: 100 }));
  return (await getBanks()).find((x) => x.name === 'HNB')!;
}
const cheque2 = async (billId: number) => (await getPurchaseInvoices()).find((x) => x.id === billId)!;
