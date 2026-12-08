import Link from 'next/link';
import { CalendarDays, Clock, PackageOpen, TrendingUp, TriangleAlert, Wrench } from 'lucide-react';
import { getDashboardPeriods, getDashboardTotals, getJobCards, getNavCounts, getParts, type PeriodFigures } from '@/lib/data';
import { currentMonth, formatLKR, isoDate, monthLabel } from '@/lib/format';
import { JobStatusBadge, Plate, cardCls, theadRowCls } from '@/components/ui';
import { requirePage } from '@/lib/session';

const TONES = {
  blue: { icon: 'bg-blue-50 text-blue-600', value: 'text-slate-900', hover: 'hover:border-blue-300' },
  rose: { icon: 'bg-rose-50 text-rose-600', value: 'text-rose-600', hover: 'hover:border-rose-300' },
  amber: { icon: 'bg-amber-50 text-amber-600', value: 'text-amber-700', hover: 'hover:border-amber-300' },
  emerald: { icon: 'bg-emerald-50 text-emerald-600', value: 'text-emerald-700', hover: 'hover:border-emerald-300' },
} as const;

type Kpi = { href: string; label: string; value: string; sub: string; icon: typeof Wrench; tone: keyof typeof TONES };

/** One row of four dashboard cards. */
function KpiRow({ kpis }: { kpis: Kpi[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {kpis.map((k) => {
        const t = TONES[k.tone];
        const Icon = k.icon;
        return (
          <Link key={k.label} href={k.href} className={`${cardCls} p-4 transition-colors ${t.hover}`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">{k.label}</span>
              <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${t.icon}`}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <p className={`mt-2 truncate text-xl font-bold sm:text-2xl ${t.value}`}>{k.value}</p>
            <p className="mt-1 text-xs text-slate-500">{k.sub}</p>
          </Link>
        );
      })}
    </div>
  );
}

/** Job cards opened, parts sold, new credit and money received in a period. */
function periodKpis(p: PeriodFigures, when: string): Kpi[] {
  return [
    { href: '/job-cards', label: `Job Cards Opened ${when}`, value: String(p.jobs), sub: 'New job cards', icon: Wrench, tone: 'blue' },
    { href: '/inventory', label: `Parts Sold ${when}`, value: String(p.partsSold), sub: 'Spare-part units on invoices', icon: PackageOpen, tone: 'rose' },
    { href: '/billing', label: `Credit Given ${when}`, value: formatLKR(p.credit), sub: 'Still unpaid on bills issued', icon: Clock, tone: 'amber' },
    { href: '/billing', label: `Collected ${when}`, value: formatLKR(p.collected), sub: 'Cash, card & bank received', icon: TrendingUp, tone: 'emerald' },
  ];
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="-mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
      <CalendarDays className="h-3.5 w-3.5" />
      {children}
    </h3>
  );
}

export default async function DashboardPage() {
  await requirePage('dashboard');
  const todayStr = isoDate();
  const monthStr = currentMonth();
  const [activeJobs, parts, totals, counts, period] = await Promise.all([
    getJobCards({ activeOnly: true }),
    getParts(),
    getDashboardTotals(),
    getNavCounts(),
    getDashboardPeriods(todayStr, monthStr),
  ]);
  const lowStock = parts.filter((p) => p.stock <= p.minStock);
  const ready = activeJobs.filter((j) => j.status === 'Ready for Pickup').length;

  const kpis: Kpi[] = [
    { href: '/job-cards', label: 'Active Job Cards', value: String(activeJobs.length), sub: `${ready} ready for pickup`, icon: Wrench, tone: 'blue' },
    { href: '/inventory', label: 'Low Stock Alerts', value: String(lowStock.length), sub: 'Parts at or below min level', icon: TriangleAlert, tone: 'rose' },
    { href: '/billing', label: 'Unpaid Credit Balance', value: formatLKR(totals.outstanding), sub: `Across ${counts.creditInvoices} credit invoices`, icon: Clock, tone: 'amber' },
    { href: '/billing', label: 'Collected Revenue', value: formatLKR(totals.collected), sub: 'Confirmed cash/card receipts', icon: TrendingUp, tone: 'emerald' },
  ];

  return (
    <>
      <KpiRow kpis={kpis} />

      <SectionTitle>Today — {todayStr}</SectionTitle>
      <KpiRow kpis={periodKpis(period.today, 'Today')} />

      <SectionTitle>This Month — {monthLabel(monthStr)}</SectionTitle>
      <KpiRow kpis={periodKpis(period.month, 'This Month')} />

      <div className={`${cardCls} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Workshop Floor — Active Job Cards</h2>
            <p className="text-xs text-slate-500">Live status of bikes currently in service bays</p>
          </div>
          <Link href="/job-cards" className="text-xs font-medium text-blue-600 hover:text-blue-700">
            View All →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Job ID</th>
                <th className="px-4 py-3">Bike & Owner</th>
                <th className="px-4 py-3">Mechanic</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {activeJobs.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                    No active job cards on the floor.
                  </td>
                </tr>
              )}
              {activeJobs.map((job) => (
                <tr key={job.id} className="transition-colors hover:bg-slate-50/80">
                  <td className="px-4 py-3 font-semibold whitespace-nowrap text-slate-900">{job.jobNumber}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                      <Plate>{job.plateNumber}</Plate>
                      <span className="font-normal text-slate-500">{job.makeModel}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">{job.customerName}</div>
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-700">{job.mechanicName ?? 'Unassigned'}</td>
                  <td className="px-4 py-3">
                    <JobStatusBadge status={job.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {lowStock.length > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3 sm:items-center">
            <div className="shrink-0 rounded-lg bg-rose-100 p-2 text-rose-600">
              <PackageOpen className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-rose-900">Inventory Reorder Attention Needed</h3>
              <p className="mt-0.5 text-xs text-rose-700">{lowStock.map((i) => `${i.name} (${i.stock} left)`).join(' • ')}</p>
            </div>
          </div>
          <Link href="/inventory" className="shrink-0 self-start rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 sm:self-center">
            Restock Parts
          </Link>
        </div>
      )}
    </>
  );
}
