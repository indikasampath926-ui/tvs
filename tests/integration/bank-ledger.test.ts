import { beforeEach, describe, expect, it } from 'vitest';
import { addBank, addBankEntry, deleteBank, deleteBankTransaction } from '@/actions/bank';
import { addBankCategory, deleteBankCategory, updateBankCategory } from '@/actions/bank-categories';
import { addExpense, deleteExpense } from '@/actions/expenses';
import { getBankCategories, getBanks, getCashOpening } from '@/lib/data';
import { query } from '@/lib/db';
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

    fails(await addBankEntry({ bankId: cb, date: today(), type: 'Cash Deposit', amount: 7000 }), /Only Rs\. 6,000\.00 cash in hand/);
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

  it('other deposits and withdrawals change only the bank; a withdrawal cannot exceed the balance', async () => {
    ok(await addBank({ name: 'Sampath', openingBalance: 1000 }));
    const s = await bankId('Sampath');
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Deposit', amount: 2500, note: 'Cheque from customer' }));
    fails(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 5000 }), /Only Rs\. 3,500\.00 in Sampath/);
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 500 }));
    expect(await balance('Sampath')).toBe(3000);
    expect(await getCashOpening(tomorrow())).toBe(10000);
    fails(await addBankEntry({ bankId: s, date: tomorrow(), type: 'Deposit', amount: 1 }), /future/);
  });

  it('withdrawal categories from Settings: required once set up, renamed on old entries, in-use ones not deleted', async () => {
    ok(await addBank({ name: 'Sampath', openingBalance: 5000 }));
    const s = await bankId('Sampath');
    ok(await addBankCategory('Loan Payment'));
    fails(await addBankCategory('loan payment'), /already in the list/);
    fails(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 100 }), /Pick a withdrawal category/);
    fails(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 100, category: 'Rent' }), /not found/);
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Withdrawal', amount: 1200, category: 'Loan Payment' }));
    // Deposits never carry a category.
    ok(await addBankEntry({ bankId: s, date: today(), type: 'Deposit', amount: 300, category: 'Loan Payment' }));
    expect(await query('SELECT txn_type AS type, category, description FROM bank_transactions ORDER BY id')).toEqual([
      { type: 'Withdrawal', category: 'Loan Payment', description: 'Loan Payment' },
      { type: 'Deposit', category: null, description: 'Deposit' },
    ]);
    const [cat] = await getBankCategories();
    expect(cat).toMatchObject({ name: 'Loan Payment', used: 1 });
    fails(await deleteBankCategory(cat.id), /used by 1 withdrawal/);
    ok(await updateBankCategory(cat.id, 'Lease Payment'));
    expect((await one<{ c: string }>('SELECT category AS c FROM bank_transactions WHERE txn_type = ?', ['Withdrawal'])).c).toBe('Lease Payment');
    signInAs(u.mechanic);
    fails(await addBankCategory('Fuel'), /privilege/);
  });
});
