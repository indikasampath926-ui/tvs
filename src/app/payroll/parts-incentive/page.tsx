import { getLabourIncentiveLines, getLabourIncentives, getPartsIncentiveLines, getPartsIncentives } from '@/lib/data';
import { currentMonth } from '@/lib/format';
import { requirePage } from '@/lib/session';
import { PartsIncentiveView } from './PartsIncentiveView';

export default async function PartsIncentivePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePage('parts_incentive');
  const { month: m } = await searchParams;
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : currentMonth();
  const [rows, lines, labourLines] = await Promise.all([getPartsIncentives(month), getPartsIncentiveLines(month), getLabourIncentiveLines(month)]);
  const labourRows = await getLabourIncentives(month, labourLines);
  return <PartsIncentiveView month={month} rows={rows} lines={lines} labourRows={labourRows} labourLines={labourLines} />;
}
