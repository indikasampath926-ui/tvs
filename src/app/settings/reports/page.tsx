import { getSalesReport } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { ReportsView } from './ReportsView';

const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  // Default: this month so far.
  const to = isDate(sp.to) ? sp.to! : isoDate();
  const from = isDate(sp.from) ? sp.from! : `${to.slice(0, 7)}-01`;
  const [a, b] = from <= to ? [from, to] : [to, from];
  return <ReportsView report={await getSalesReport(a, b)} />;
}
