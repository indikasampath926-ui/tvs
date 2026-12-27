import { getParts, getPurchaseInvoices, getSuppliers } from '@/lib/data';
import { PurchasesView } from './PurchasesView';
import { getSupplierLedger } from '@/lib/supplier-ledger-data';
import { requirePage } from '@/lib/session';

export default async function PurchasesPage() {
  await requirePage('purchases');
  const [purchases, suppliers, parts, ledger] = await Promise.all([getPurchaseInvoices(), getSuppliers(), getParts(), getSupplierLedger()]);
  return <PurchasesView purchases={purchases} suppliers={suppliers} parts={parts} ledger={ledger} />;
}
