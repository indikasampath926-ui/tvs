import { getPayroll, getSalaryAdvances, getSalaryDeductions } from '@/lib/data';
import { currentMonth } from '@/lib/format';
import { PayrollView } from './PayrollView';
import { requirePage } from '@/lib/session';

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePage('payroll');
  const { month: m } = await searchParams;
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : currentMonth();
  const [rows, advances, deductions] = await Promise.all([getPayroll(month), getSalaryAdvances(month), getSalaryDeductions(month)]);
  return <PayrollView month={month} rows={rows} advances={advances} deductions={deductions} />;
}
