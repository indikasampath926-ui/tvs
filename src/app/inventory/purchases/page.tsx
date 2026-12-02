import { getParts, getPurchaseInvoices, getSuppliers } from '@/lib/data';
import { PurchasesView } from './PurchasesView';

export default async function PurchasesPage() {
  const [purchases, suppliers, parts] = await Promise.all([getPurchaseInvoices(), getSuppliers(), getParts()]);
  return <PurchasesView purchases={purchases} suppliers={suppliers} parts={parts} />;
}
