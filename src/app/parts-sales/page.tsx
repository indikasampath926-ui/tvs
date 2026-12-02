import { getCustomers, getInvoices, getParts } from '@/lib/data';
import { PartsSalesView } from './PartsSalesView';

export default async function PartsSalesPage() {
  const [sales, customers, parts] = await Promise.all([getInvoices({ partsSales: true }), getCustomers(), getParts()]);
  return <PartsSalesView sales={sales} customers={customers} parts={parts} />;
}
