import { getAllowancesPage } from '@/lib/data';
import { currentMonth } from '@/lib/format';
import { requirePage } from '@/lib/session';
import { AllowancesView } from './AllowancesView';

export default async function AllowancesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePage('payroll');
  const { month: m } = await searchParams;
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : currentMonth();
  return <AllowancesView data={await getAllowancesPage(month)} />;
}
