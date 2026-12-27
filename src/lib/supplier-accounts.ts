// Supplier sub-ledgers seen from the Bank and Cash Ledgers (shared types).

/** Ledger category of a payment to a supplier: only saved through the supplier payment form, posted to a bill. */
export const SUPPLIER_PAYMENT_CATEGORY = 'Supplier Payment';

/** A credit / cheque bill with money still owed. */
export interface SupplierOpenBill {
  id: number;
  supplierId: number;
  supplierName: string;
  billNo: string | null;
  billDate: string;
  dueDate: string | null;
  paymentType: 'Credit' | 'Cheque';
  total: number;
  balance: number;
}

/** One supplier's account: bills, payments and what is owed. */
export interface SupplierAccount {
  supplier: { id: number; name: string; phone: string | null };
  bills: { id: number; billNo: string | null; billDate: string; dueDate: string | null; paymentType: string; total: number; paid: number; status: string }[];
  payments: {
    id: number;
    purchaseId: number;
    billNo: string | null;
    date: string;
    amount: number;
    method: string;
    chequeNo: string | null;
    chequeStatus: string;
    note: string | null;
    /** Bank Ledger bank it was withdrawn from (null = cash, or not in the Bank Ledger). */
    bankName: string | null;
    bankTxnId: number | null;
  }[];
  billed: number;
  paid: number;
  balance: number;
  paidByBank: number;
  paidInCash: number;
}

/** A supplier's payments in one ledger, totalled (for the "By supplier" breakdown). */
export interface SupplierPaymentGroup {
  supplierId: number;
  supplierName: string;
  count: number;
  total: number;
}

/** Group ledger rows that belong to a supplier; the biggest total first. */
export function groupBySupplier<T>(rows: T[], pick: (r: T) => { supplierId: number | null; supplierName: string | null; amount: number }): SupplierPaymentGroup[] {
  const m = new Map<number, SupplierPaymentGroup>();
  for (const r of rows) {
    const { supplierId, supplierName, amount } = pick(r);
    if (!supplierId) continue;
    const g = m.get(supplierId) ?? { supplierId, supplierName: supplierName ?? 'Supplier', count: 0, total: 0 };
    g.count += 1;
    g.total = Math.round((g.total + amount) * 100) / 100;
    m.set(supplierId, g);
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.supplierName.localeCompare(b.supplierName));
}
