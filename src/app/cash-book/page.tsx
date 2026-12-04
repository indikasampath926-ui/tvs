import { getCashCategories, getExpenses, getPurchaseInvoices } from '@/lib/data';
import { currentMonth } from '@/lib/format';
import { CashBookView } from './CashBookView';

export default async function CashBookPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: m } = await searchParams;
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : currentMonth();
  const [expenses, purchases, categories] = await Promise.all([getExpenses(month), getPurchaseInvoices({ month }), getCashCategories()]);
  return <CashBookView month={month} expenses={expenses} purchases={purchases} categories={categories} />;
}
