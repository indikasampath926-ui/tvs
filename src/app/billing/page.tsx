import { getBikes, getCustomers, getInvoices, getParts } from '@/lib/data';
import { BillingView } from './BillingView';

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const [invoices, customers, bikes, parts] = await Promise.all([getInvoices(), getCustomers(), getBikes(), getParts()]);
  return <BillingView invoices={invoices} customers={customers} bikes={bikes} parts={parts} initialTab={tab === 'credit' ? 'credit' : 'all'} />;
}
