import { getParts, getPurchaseInvoices, getSuppliers } from '@/lib/data';
import { PurchasesView } from './PurchasesView';
import { getSupplierLedger } from '@/lib/supplier-ledger-data';
import { requirePage } from '@/lib/session';

const TABS = ['bills', 'cheques', 'credit', 'paid', 'ledger'] as const;

// ?tab=ledger&supplier=<id> opens one supplier's ledger (linked from the Bank / Cash Ledger supplier sub-ledgers).
export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ tab?: string; supplier?: string }> }) {
  await requirePage('purchases');
  const sp = await searchParams;
  const tab = TABS.find((t) => t === sp.tab);
  const supplier = Number(sp.supplier);
  const [purchases, suppliers, parts, ledger] = await Promise.all([getPurchaseInvoices(), getSuppliers(), getParts(), getSupplierLedger()]);
  return <PurchasesView purchases={purchases} suppliers={suppliers} parts={parts} ledger={ledger} initialTab={tab} initialSupplierId={Number.isInteger(supplier) && supplier > 0 ? supplier : undefined} />;
}
