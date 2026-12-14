import { getAttendanceDay, getAttendanceMonth } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { AttendanceView } from './AttendanceView';
import { requirePage } from '@/lib/session';

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  await requirePage('attendance');
  const { date: d } = await searchParams;
  const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : isoDate();
  const [day, month] = await Promise.all([getAttendanceDay(date), getAttendanceMonth(date.slice(0, 7))]);
  return <AttendanceView key={date} date={date} day={day} month={month} />;
}
