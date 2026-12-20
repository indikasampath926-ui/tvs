import { beforeEach, describe, expect, it } from 'vitest';
import { addBank, addBankEntry, deleteBank, deleteBankTransaction } from '@/actions/bank';
import { addBankCategory, deleteBankCategory, updateBankCategory } from '@/actions/bank-categories';
import { addExpense, deleteExpense } from '@/actions/expenses';
import { getBankCategories, getBankTransactions, getBanks, getCashOpening } from '@/lib/data';
import { query } from '@/lib/db';
import { bankProfit } from '@/lib/types';
import { fails, ok, one, resetDb, signInAs, today, tomorrow, type TestUsers } from './helpers';

let u: TestUsers;

beforeEach(async () => {
  u = await resetDb();
  signInAs(u.admin);
  // Rs. 10,000 cash in hand today.
  ok(await addExpense({ date: today(), category: 'Cash In / Top-up', description: 'Float', amount: 10000, payType: 'Cash' }));
});

const bankId = async (name: string) => (await one<{ id: number }>('SELECT id FROM banks WHERE name = ?', [name])).id;
const balance = async (name: string) => (await getBanks()).find((b) => b.name === name)!.balance;

describe('bank ledger', () => {
  it('a cash deposit reduces the Cash Ledger and increases that bank only', async () => {
    ok(await addBank({ name: 'Commercial Bank', accountNo: '8001', openingBalance: 5000 }));
    ok(await addBank({ name: 'BOC', accountNo: '7002' }));
    fails(await addBank({ name: 'Commercial Bank', accountNo: '8001' }), /already in the Bank Ledger/);
    const cb = await bankId('Commercial Bank');

    ok(await addBankEntry({ bankId: cb, date: today(), type: 'Cash Deposit', amount: 4000, note: 'Slip 55' }));
    expect(await getCashOpening(tomorrow())).toBe(6000);
    expect(await balance('Commercial Bank')).toBe(9000);
    expect(await balance('BOC')).toBe(0);
    const exp = await one<{ category: string; amount: number }>("SELECT category, amount FROM expenses WHERE category = 'Bank Deposit'");
    expect(exp).toEqual({ category: 'Bank Deposit', amount: 4000 });

    // More than the cash in hand is allowed: cash in hand goes negative (6,000 − 7,000).
    ok(await addBankEntry({ bankId: cb, date: today(), type: 'Cash Deposit', amount: 7000 }));
    expect(await getCashOpening(tomorrow())).toBe(-1000);
    expect(await balance('Commercial Bank')).toBe(16000);
    fails(await deleteBank(cb), /has transactions/);
  });

  it('deleting a cash deposit (from either ledger) puts the cash back', async () => {
    ok(await addBank({ name: 'HNB' }));
    const hnb = await bankId('HNB');
    ok(await addBankEntry({ bankId: hnb, date: today(), type: 'Cash Deposit', amount: 3000 }));
    const t = await one<{ id: number }>('SELECT id FROM bank_transactions');
    ok(await deleteBankTransaction(t.id));
    expect(await getCashOpening(tomorrow())).toBe(10000);
    expect(await query("SELECT id FROM expenses WHERE category = 'Bank Deposit'")).toHaveLength(0);

    ok(await addBankEntry({ bankId: hnb, date: today(), type: 'Cash Deposit', amount: 2000 }));
    const e = await one<{ id: number }>("SELECT id FROM expenses WHERE category = 'Bank Deposit'");
    ok(await deleteExpense(e.id));
    expect(await query('SELECT id FROM bank_transactions')).toHaveLength(0);
    expect(await balance('HNB')).toBe(0);
  });

  it('other deposits and withdrawals change only the bank; a withdrawal may overdraw it (negative balance)', async () => {
    ok(await addBank({ name: 'Sampath', openingBalance: 1000 }));
    const s = await bankId('Sampath');
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Deposit', amount: 2500, note: 'Cheque from customer' }));
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 5000 })); // 3,500 − 5,000
    expect(await balance('Sampath')).toBe(-1500);
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 500 }));
    expect(await balance('Sampath')).toBe(-2000);
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Deposit', amount: 5000 }));
    expect(await balance('Sampath')).toBe(3000);
    expect(await getCashOpening(tomorrow())).toBe(10000);
    fails(await addBankEntry({ bankId: s, date: tomorrow(), type: 'Deposit', amount: 1 }), /future/);
  });

  it('bank categories: income on deposits, expense / drawings on withdrawals; renamed on old entries; in-use ones not deleted', async () => {
    ok(await addBank({ name: 'Sampath', openingBalance: 5000 }));
    const s = await bankId('Sampath');
    ok(await addBankCategory('Loan Payment', 'expense'));
    ok(await addBankCategory('Owner Drawings', 'drawings'));
    ok(await addBankCategory('Customer Payment', 'income'));
    fails(await addBankCategory('loan payment', 'expense'), /already in the list/);
    fails(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 100 }), /Pick a withdrawal category/);
    fails(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 100, category: 'Rent' }), /not a withdrawal category/);
    fails(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 100, category: 'Customer Payment' }), /not a withdrawal category/);
    fails(await addBankEntry({ bankId: s, date: today(), type: 'Deposit', amount: 100, category: 'Loan Payment' }), /not an income category/);
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 1200, category: 'Loan Payment' }));
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 800, category: 'Owner Drawings' }));
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Deposit', amount: 3000, category: 'Customer Payment' }));
    // A deposit's category is optional (a transfer or loan is not income).
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Deposit', amount: 500 }));
    expect(await query('SELECT txn_type AS type, category, description FROM bank_transactions ORDER BY id')).toEqual([
      { type: 'Withdrawal', category: 'Loan Payment', description: 'Loan Payment' },
      { type: 'Withdrawal', category: 'Owner Drawings', description: 'Owner Drawings' },
      { type: 'Deposit', category: 'Customer Payment', description: 'Customer Payment' },
      { type: 'Deposit', category: null, description: 'Deposit' },
    ]);

    // Net profit = income - expenses; the drawings and the uncategorised deposit are left out.
    expect(bankProfit(await getBankTransactions())).toEqual({ income: 3000, expenses: 1200, drawings: 800, netProfit: 1800 });

    const cats = await getBankCategories();
    const loan = cats.find((c) => c.name === 'Loan Payment')!;
    expect(loan).toMatchObject({ kind: 'expense', used: 1 });
    fails(await deleteBankCategory(loan.id), /used by 1 entry/);
    fails(await updateBankCategory(loan.id, 'Loan Payment', 'income'), /can't become Income/);
    // Re-filing an expense as drawings takes it out of profit.
    ok(await updateBankCategory(loan.id, 'Lease Payment', 'drawings'));
    expect((await one<{ c: string }>('SELECT category AS c FROM bank_transactions WHERE amount = 1200')).c).toBe('Lease Payment');
    expect(bankProfit(await getBankTransactions())).toEqual({ income: 3000, expenses: 0, drawings: 2000, netProfit: 3000 });
    signInAs(u.mechanic);
    fails(await addBankCategory('Fuel', 'expense'), /privilege/);
  });
});
