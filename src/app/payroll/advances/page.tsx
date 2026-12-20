import { getAdvancesPage } from '@/lib/data';
import { currentMonth } from '@/lib/format';
import { requirePage } from '@/lib/session';
import { AdvancesView } from './AdvancesView';

export default async function AdvancesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePage('payroll');
  const { month: m } = await searchParams;
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : currentMonth();
  return <AdvancesView data={await getAdvancesPage(month)} />;
}
