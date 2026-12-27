import { describe, expect, it } from 'vitest';
import { buildStatement, summarize, type LedgerEntry, type LedgerPending } from '../../src/lib/supplier-ledger';

const e = (date: string, kind: LedgerEntry['kind'], over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  supplierId: 1,
  date,
  kind,
  ref: `${kind}-${date}`,
  details: '',
  credit: 0,
  debit: 0,
  qtyOut: 0,
  qtyIn: 0,
  value: 0,
  note: null,
  href: null,
  purchaseId: null,
  ...over,
});

const entries = [
  e('2026-12-01', 'Purchase', { credit: 5000 }),
  e('2026-12-01', 'Payment', { debit: 5000 }),
  e('2026-12-10', 'Purchase', { credit: 4580 }),
  e('2026-12-12', 'Warranty Sent', { qtyOut: 1, value: 200 }),
  e('2026-12-20', 'Payment', { debit: 1000 }),
  e('2026-12-22', 'Warranty Received', { qtyIn: 1, value: 200 }),
];

describe('supplier ledger', () => {
  it('runs the balance: invoices add (credit), payments reduce (debit), warranty rows leave it unchanged', () => {
    const st = buildStatement(entries);
    expect(st.rows.map((r) => r.balance)).toEqual([5000, 0, 4580, 4580, 3580, 3580]);
    expect(st).toMatchObject({ opening: 0, credits: 9580, debits: 6000, closing: 3580, qtyOut: 1, qtyIn: 1 });
  });

  it('puts the bill before its payment on the same day', () => {
    const st = buildStatement([e('2026-12-01', 'Payment', { debit: 100 }), e('2026-12-01', 'Purchase', { credit: 100 })]);
    expect(st.rows.map((r) => r.kind)).toEqual(['Purchase', 'Payment']);
  });

  it('collapses entries before the period into the opening balance', () => {
    const st = buildStatement(entries, '2026-12-10', '2026-12-20');
    expect(st.opening).toBe(0);
    expect(st.rows).toHaveLength(3);
    expect(st.closing).toBe(3580);
    expect(buildStatement(entries, '2026-12-11').opening).toBe(4580);
    expect(buildStatement(entries, '2027-01-01')).toMatchObject({ rows: [], opening: 3580, closing: 3580 });
  });

  it('summarises balance due, warranty in/out and pending settlements', () => {
    const pending: LedgerPending[] = [
      { supplierId: 1, kind: 'Credit Due', date: '2026-12-01', ref: 'a', details: '', amount: 3580, qty: 0, overdue: true, purchaseId: null },
      { supplierId: 1, kind: 'Cheque', date: '2026-12-30', ref: 'b', details: '', amount: 500, qty: 0, overdue: false, purchaseId: null },
      { supplierId: 1, kind: 'Replacement Due', date: '2026-12-23', ref: 'c', details: '', amount: 200, qty: 2, overdue: false, purchaseId: null },
    ];
    expect(summarize(entries, pending)).toEqual({
      credits: 9580,
      debits: 6000,
      balanceDue: 3580,
      warrantyOut: 1,
      warrantyIn: 1,
      warrantyOutValue: 200,
      warrantyInValue: 200,
      pendingCredit: 3580,
      overdueCredit: 3580,
      pendingCheques: 500,
      pendingReplacements: 2,
      pendingReplacementValue: 200,
    });
  });
});
