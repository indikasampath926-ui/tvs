'use client';

import { useState } from 'react';
import { cardCls } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { isoDate, monthLabel } from '@/lib/format';
import { ATTENDANCE_STATUSES, type AttendanceStatus, type AttendanceSummary } from '@/lib/types';

/**
 * Colour-coded attendance chart (read-only — marking stays in the table above):
 *  - the selected day: one stacked bar of how many staff are Present / Half Day / Absent / On leave (follows the marks as you click them);
 *  - the month: a row of day cells (1 … 31) per employee, each coloured by that day's saved mark, under a day-number axis.
 * Colours match the marking buttons. The Monthly Summary table below carries every number as text.
 */
export const STATUS_COLOR: Record<AttendanceStatus, string> = {
  Present: '#059669', // emerald-600
  'Half Day': '#f59e0b', // amber-500
  Absent: '#e11d48', // rose-600
  Leave: '#2563eb', // blue-600
};

type Counts = Record<AttendanceStatus, number>;

const monthCounts = (m: AttendanceSummary): Counts => ({ Present: m.present, 'Half Day': m.halfDay, Absent: m.absent, Leave: m.leave });
const total = (c: Counts) => ATTENDANCE_STATUSES.reduce((t, s) => t + c[s], 0);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const gridCols = 'grid-cols-[minmax(6rem,10rem)_1fr_4.5rem]';

export function AttendanceChart({ date, dayCounts, notMarked, month }: { date: string; dayCounts: Counts; notMarked: number; month: AttendanceSummary[] }) {
  const [hover, setHover] = useState<number | 'day' | null>(null);
  const rows = month.map((m) => ({ ...m, counts: monthCounts(m) }));
  // The month's days, 1 … 28–31.
  const ym = date.slice(0, 7);
  const dim = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
  const dayNums = Array.from({ length: dim }, (_, i) => i + 1);
  const selDay = Number(date.slice(8, 10));
  const ymd = (d: number) => `${ym}-${String(d).padStart(2, '0')}`;
  const today = isoDate();
  const dayTotal = total(dayCounts) + notMarked;

  return (
    <div className={`${cardCls} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            Attendance Chart
            <InfoTip>Hover a bar or a row for its numbers — the table below lists them all. The selected day is outlined.</InfoTip>
          </h2>
        </div>
        <Legend />
      </div>

      <div className="space-y-5 p-5">
        {/* The selected day — follows the marks in the table above, saved or not. */}
        <div>
          <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Staff on {date}</p>
          <div className="relative" onMouseEnter={() => setHover('day')} onMouseLeave={() => setHover(null)}>
            {dayTotal === 0 ? (
              <p className="text-xs text-slate-400">No staff.</p>
            ) : (
              <Bar counts={dayCounts} rest={notMarked} scale={dayTotal} height="h-4" />
            )}
            {hover === 'day' && dayTotal > 0 && (
              <Tooltip
                title={`${date} — ${dayTotal} staff`}
                counts={dayCounts}
                unit={(n) => `${n}`}
                extra={notMarked > 0 ? `Not marked: ${notMarked}` : undefined}
              />
            )}
          </div>
        </div>

        {/* The month — one cell per day per employee, under a day-number axis (saved marks). */}
        <div>
          <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Days in {monthLabel(ym)}, per employee <span className="font-normal normal-case">(saved marks)</span>
          </p>
          {rows.length === 0 ? (
            <p className="text-xs text-slate-400">No staff.</p>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[44rem] space-y-0.5">
                {/* Day numbers */}
                <div className={`grid ${gridCols} items-end gap-3 px-1`}>
                  <span />
                  <div className="grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${dim}, minmax(0, 1fr))` }}>
                    {dayNums.map((d) => (
                      <span
                        key={d}
                        className={`text-center text-[10px] tabular-nums ${d === selDay ? 'font-bold text-slate-900' : 'text-slate-400'}`}
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                  <span />
                </div>
                {rows.map((r) => (
                  <div
                    key={r.staffId}
                    className={`relative grid ${gridCols} items-center gap-3 rounded-md px-1 py-1 hover:bg-slate-50`}
                    onMouseEnter={() => setHover(r.staffId)}
                    onMouseLeave={() => setHover(null)}
                  >
                    <span className="truncate text-xs font-medium text-slate-700" title={r.name}>
                      {r.name}
                    </span>
                    <div className="grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${dim}, minmax(0, 1fr))` }}>
                      {dayNums.map((d) => {
                        const st = r.days[d];
                        const future = ymd(d) > today;
                        return (
                          <span
                            key={d}
                            title={`${ymd(d)}: ${st ?? (future ? '—' : 'Not marked')}`}
                            style={st ? { backgroundColor: STATUS_COLOR[st] } : undefined}
                            className={`h-3 rounded-[3px] ${st ? '' : future ? 'bg-slate-50' : 'bg-slate-200'} ${d === selDay ? 'ring-2 ring-slate-400 ring-offset-1' : ''}`}
                          />
                        );
                      })}
                    </div>
                    <span className="text-right text-xs text-slate-600 tabular-nums" title="Days worked = Present + ½ Half Day">
                      {r.daysWorked} worked
                    </span>
                    {hover === r.staffId && (
                      <Tooltip
                        title={`${r.name} — ${monthLabel(ym)}`}
                        counts={r.counts}
                        unit={(n) => plural(n, 'day')}
                        extra={`Days worked: ${r.daysWorked}`}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A stacked bar: one segment per status (2px gaps between them), rounded at both ends; `rest` = a grey segment (not marked). */
function Bar({ counts, rest = 0, scale, height }: { counts: Counts; rest?: number; scale: number; height: string }) {
  const parts = [
    ...ATTENDANCE_STATUSES.filter((s) => counts[s] > 0).map((s) => ({ key: s, n: counts[s], color: STATUS_COLOR[s] })),
    ...(rest > 0 ? [{ key: 'rest', n: rest, color: '#cbd5e1' }] : []),
  ];
  return (
    <div className={`flex ${height} w-full gap-[2px] overflow-hidden rounded`}>
      {parts.map((p) => (
        <div key={p.key} style={{ width: `${(p.n / scale) * 100}%`, backgroundColor: p.color }} className="h-full min-w-[3px]" />
      ))}
    </div>
  );
}

function Legend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
      {ATTENDANCE_STATUSES.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: STATUS_COLOR[s] }} />
          {s}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
        Not marked
      </li>
    </ul>
  );
}

function Tooltip({ title, counts, unit, extra }: { title: string; counts: Counts; unit: (n: number) => string; extra?: string }) {
  return (
    <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 w-52 -translate-x-1/2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-lg">
      <p className="mb-1.5 font-semibold text-slate-900">{title}</p>
      <ul className="space-y-0.5">
        {ATTENDANCE_STATUSES.map((s) => (
          <li key={s} className="flex items-center justify-between gap-3 text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: STATUS_COLOR[s] }} />
              {s}
            </span>
            <span className="font-semibold text-slate-900 tabular-nums">{unit(counts[s])}</span>
          </li>
        ))}
      </ul>
      {extra && <p className="mt-1.5 border-t border-slate-100 pt-1.5 text-slate-600">{extra}</p>}
    </div>
  );
}
