import { getBikes, getCustomers, getParts, getQuotations, getStaff } from '@/lib/data';
import { QuotationsView } from './QuotationsView';
import { requirePage } from '@/lib/session';

export default async function QuotationsPage() {
  await requirePage('quotations');
  const [quotations, customers, bikes, parts, staff] = await Promise.all([getQuotations(), getCustomers(), getBikes(), getParts(), getStaff()]);
  return <QuotationsView quotations={quotations} customers={customers} bikes={bikes} parts={parts} staff={staff} />;
}
