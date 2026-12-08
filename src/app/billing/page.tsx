import { getBikes, getCustomers, getInvoices, getParts } from '@/lib/data';
import { BillingView } from './BillingView';
import { requirePage } from '@/lib/session';

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requirePage('billing');
  const { tab } = await searchParams;
  const [invoices, customers, bikes, parts] = await Promise.all([getInvoices(), getCustomers(), getBikes(), getParts()]);
  return <BillingView invoices={invoices} customers={customers} bikes={bikes} parts={parts} initialTab={tab === 'credit' ? 'credit' : 'all'} />;
}
