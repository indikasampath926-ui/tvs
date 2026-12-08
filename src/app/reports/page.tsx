import { getSalesReport } from '@/lib/data';
import { isoDate } from '@/lib/format';
import { REPORT_KINDS, getCategoryReport, type ReportKind } from '@/lib/reports';
import { CategoryReportView } from './CategoryReportView';
import { ReportTypeTabs } from './ReportTypeTabs';
import { ReportsView } from './ReportsView';
import { requirePage } from '@/lib/session';

const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ type?: string; from?: string; to?: string }> }) {
  await requirePage('reports');
  const sp = await searchParams;
  const type: ReportKind = (REPORT_KINDS as readonly string[]).includes(sp.type ?? '') ? (sp.type as ReportKind) : 'sales';
  // Default: this month so far.
  const to = isDate(sp.to) ? sp.to! : isoDate();
  const from = isDate(sp.from) ? sp.from! : `${to.slice(0, 7)}-01`;
  const [a, b] = from <= to ? [from, to] : [to, from];

  return (
    <>
      <ReportTypeTabs type={type} from={a} to={b} />
      {type === 'sales' ? <ReportsView report={await getSalesReport(a, b)} /> : <CategoryReportView key={`${type}-${a}-${b}`} report={await getCategoryReport(type, a, b)} />}
    </>
  );
}
