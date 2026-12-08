import { getParts, getPurchaseInvoices, getSuppliers } from '@/lib/data';
import { PurchasesView } from './PurchasesView';
import { requirePage } from '@/lib/session';

export default async function PurchasesPage() {
  await requirePage('inventory');
  const [purchases, suppliers, parts] = await Promise.all([getPurchaseInvoices(), getSuppliers(), getParts()]);
  return <PurchasesView purchases={purchases} suppliers={suppliers} parts={parts} />;
}
