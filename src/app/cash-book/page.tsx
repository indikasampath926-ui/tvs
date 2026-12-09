import { getCashCategories, getCashMovements, getCashOpening, getExpenses, getPurchaseInvoices } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { CashBookView } from './CashBookView';
import { requirePage } from '@/lib/session';

export default async function CashBookPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  await requirePage('cashbook');
  const { date: d } = await searchParams;
  // The cash ledger works one day at a time — today by default.
  const date = d && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(d) ? d : isoDate();
  const month = date.slice(0, 7);
  const [expenses, purchases, categories, movements, opening] = await Promise.all([
    getExpenses(month),
    getPurchaseInvoices({ month }),
    getCashCategories(),
    getCashMovements(month),
    getCashOpening(date),
  ]);
  return <CashBookView date={date} opening={opening} expenses={expenses} purchases={purchases} categories={categories} movements={movements} />;
}
