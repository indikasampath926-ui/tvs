import { getBanks, getCashCategories, getCashMovements, getCashOpening, getExpenses, getPurchaseInvoices } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { CashBookView } from './CashBookView';
import { requirePage } from '@/lib/session';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Every YYYY-MM from `from` to `to`. */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  while (true) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    out.push(ym);
    if (ym >= end) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

const uniqueById = <T extends { id: number }>(rows: T[]) => [...new Map(rows.map((r) => [r.id, r])).values()];

export default async function CashBookPage({ searchParams }: { searchParams: Promise<{ date?: string; from?: string; to?: string }> }) {
  await requirePage('cashbook');
  const sp = await searchParams;
  const today = isoDate();
  // One day (?date=) or a range (?from=&to=); today by default.
  let to = sp.to && DAY.test(sp.to) ? sp.to : sp.date && DAY.test(sp.date) ? sp.date : today;
  let from = sp.from && DAY.test(sp.from) ? sp.from : to;
  if (to > today) to = today;
  if (from > to) [from, to] = [to, from];
  let months = monthsBetween(from, to);
  // At most 24 months at once: a longer range starts at the first of those months (so balances match what is shown).
  if (months.length > 24) {
    months = months.slice(-24);
    from = `${months[0]}-01`;
  }
  const [expenses, purchases, categories, movements, opening, banks] = await Promise.all([
    Promise.all(months.map((m) => getExpenses(m))).then((r) => uniqueById(r.flat())),
    Promise.all(months.map((month) => getPurchaseInvoices({ month }))).then((r) => uniqueById(r.flat())),
    getCashCategories(),
    Promise.all(months.map((m) => getCashMovements(m))).then((r) => r.flat()),
    getCashOpening(from),
    getBanks(),
  ]);
  return (
    <CashBookView
      from={from}
      date={to}
      opening={opening}
      expenses={expenses}
      purchases={purchases}
      categories={categories}
      movements={movements}
      banks={banks}
    />
  );
}
