import Link from 'next/link';
import { getActivityLogs } from '@/lib/data';
import { formatDateTime } from '@/lib/format';
import { ACTIVITY_MODULES } from '@/lib/types';
import { cardCls } from '@/components/ui';
import { requirePage } from '@/lib/session';

export default async function ActivityLogPage({ searchParams }: { searchParams: Promise<{ module?: string }> }) {
  await requirePage('settings');
  const { module } = await searchParams;
  const active = ACTIVITY_MODULES.includes(module as never) ? module : undefined;
  const logs = await getActivityLogs(active);

  return (
    <>
      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {['All', ...ACTIVITY_MODULES].map((m) => {
            const selected = (m === 'All' && !active) || m === active;
            return (
              <Link
                key={m}
                href={m === 'All' ? '/settings/activity-log' : `/settings/activity-log?module=${encodeURIComponent(m)}`}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  selected ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {m}
              </Link>
            );
          })}
        </div>
        <span className="text-xs text-slate-500">Showing {logs.length} most recent events</span>
      </div>

      <div className={`${cardCls} divide-y divide-slate-100 overflow-hidden`}>
        {logs.length === 0 && <p className="p-10 text-center text-xs text-slate-400">No activity recorded yet.</p>}
        {logs.map((log) => (
          <div key={log.id} className="flex flex-col justify-between gap-2 p-4 hover:bg-slate-50/70 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 shrink-0 rounded border border-blue-100 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{log.module}</span>
              <div>
                <p className="text-sm font-medium text-slate-900">{log.action}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Performed by {log.user} • Log ID: ACT-{log.id}
                </p>
              </div>
            </div>
            <span className="shrink-0 font-mono text-xs text-slate-500">{formatDateTime(log.timestamp)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
