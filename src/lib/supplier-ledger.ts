// Supplier Ledger (Purchases → Supplier Ledger): one statement per supplier.
// Money: supplier invoices are CREDITS (what we owe), payments are DEBITS; balance due = credits − debits.
// Warranty: parts sent out on claims / returned (outflow) and replacement parts received (inflow) are goods
// movements — free of charge, so they are listed with their quantity and value at catalog cost but never change the money balance.

export const LEDGER_KINDS = ['Purchase', 'Payment', 'Warranty Sent', 'Warranty Received', 'Warranty Returned'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_KIND_HINT: Record<LedgerKind, string> = {
  Purchase: 'Supplier invoice — adds to what we owe (credit)',
  Payment: 'Payment to the supplier — reduces what we owe (debit)',
  'Warranty Sent': 'Warranty claim sent to the supplier — faulty parts out (outflow)',
  'Warranty Received': 'Warranty replacement part received from the supplier (inflow)',
  'Warranty Returned': 'Replacement part returned to the supplier (outflow)',
};

export interface LedgerEntry {
  supplierId: number;
  date: string;
  kind: LedgerKind;
  /** Bill no., claim no., WR no.… */
  ref: string;
  details: string;
  /** Money we owe (supplier invoices). */
  credit: number;
  /** Money paid (payments). */
  debit: number;
  /** Warranty goods out (claims sent, parts returned) / in (replacements received). */
  qtyOut: number;
  qtyIn: number;
  /** Warranty rows: value at catalog cost (information only). */
  value: number;
  /** Cheque payment not cleared yet, etc. */
  note: string | null;
  /** Page to open the source record. */
  href: string | null;
  /** Supplier invoice behind a Purchase / Payment row (opens its line-item breakdown). */
  purchaseId: number | null;
}

/** Something still to settle with the supplier. */
export interface LedgerPending {
  supplierId: number;
  kind: 'Credit Due' | 'Cheque' | 'Replacement Due';
  date: string | null;
  ref: string;
  details: string;
  amount: number;
  qty: number;
  overdue: boolean;
  /** Credit / cheque rows: the supplier invoice (opens its line items). */
  purchaseId: number | null;
}

export interface LedgerSummary {
  credits: number;
  debits: number;
  balanceDue: number;
  warrantyOut: number;
  warrantyIn: number;
  warrantyOutValue: number;
  warrantyInValue: number;
  pendingCredit: number;
  overdueCredit: number;
  pendingCheques: number;
  pendingReplacements: number;
  pendingReplacementValue: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const ORDER: Record<LedgerKind, number> = { Purchase: 0, 'Warranty Sent': 1, 'Warranty Returned': 2, 'Warranty Received': 3, Payment: 4 };

/** Oldest first; on one day the bill comes before its payment. */
export function sortEntries(list: LedgerEntry[]): LedgerEntry[] {
  return [...list].sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind] || a.ref.localeCompare(b.ref));
}

/**
 * Statement for a date range: entries before `from` collapse into the opening balance; each row gets its running balance.
 * `from` / `to` are YYYY-MM-DD or '' (open).
 */
export function buildStatement(entries: LedgerEntry[], from = '', to = '') {
  const sorted = sortEntries(entries);
  let opening = 0;
  const rows: (LedgerEntry & { balance: number })[] = [];
  let balance = 0;
  for (const e of sorted) {
    if (from && e.date < from) {
      opening = round2(opening + e.credit - e.debit);
      continue;
    }
    if (to && e.date > to) continue;
    if (!rows.length) balance = opening;
    balance = round2(balance + e.credit - e.debit);
    rows.push({ ...e, balance });
  }
  const sum = (f: (e: LedgerEntry) => number) => round2(rows.reduce((s, e) => s + f(e), 0));
  return {
    opening,
    rows,
    credits: sum((e) => e.credit),
    debits: sum((e) => e.debit),
    closing: rows.length ? rows[rows.length - 1].balance : opening,
    qtyOut: sum((e) => e.qtyOut),
    qtyIn: sum((e) => e.qtyIn),
  };
}

/** All-time position with one supplier. */
export function summarize(entries: LedgerEntry[], pending: LedgerPending[]): LedgerSummary {
  const sum = <T,>(list: T[], f: (x: T) => number) => round2(list.reduce((t, x) => t + f(x), 0));
  const credit = pending.filter((p) => p.kind === 'Credit Due');
  const repl = pending.filter((p) => p.kind === 'Replacement Due');
  const credits = sum(entries, (e) => e.credit);
  const debits = sum(entries, (e) => e.debit);
  return {
    credits,
    debits,
    balanceDue: round2(credits - debits),
    warrantyOut: sum(entries, (e) => e.qtyOut),
    warrantyIn: sum(entries, (e) => e.qtyIn),
    warrantyOutValue: sum(entries.filter((e) => e.qtyOut > 0), (e) => e.value),
    warrantyInValue: sum(entries.filter((e) => e.qtyIn > 0), (e) => e.value),
    pendingCredit: sum(credit, (p) => p.amount),
    overdueCredit: sum(credit.filter((p) => p.overdue), (p) => p.amount),
    pendingCheques: sum(pending.filter((p) => p.kind === 'Cheque'), (p) => p.amount),
    pendingReplacements: sum(repl, (p) => p.qty),
    pendingReplacementValue: sum(repl, (p) => p.amount),
  };
}
