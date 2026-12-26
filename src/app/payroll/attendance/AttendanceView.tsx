'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarCheck, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { saveAttendance } from '@/actions/attendance';
import { EmptyRow, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { isoDate, monthLabel } from '@/lib/format';
import { AttendanceChart } from './AttendanceChart';
import { ATTENDANCE_STATUSES, type AttendanceRow, type AttendanceStatus, type AttendanceSummary } from '@/lib/types';

const STATUS_STYLE: Record<AttendanceStatus, { on: string; label: string }> = {
  Present: { on: 'bg-emerald-600 text-white border-emerald-600', label: 'Present' },
  'Half Day': { on: 'bg-amber-500 text-white border-amber-500', label: 'Half Day' },
  Absent: { on: 'bg-rose-600 text-white border-rose-600', label: 'Absent' },
  Leave: { on: 'bg-blue-600 text-white border-blue-600', label: 'Leave' },
};

const shiftDate = (date: string, days: number) => isoDate(days, new Date(`${date}T12:00:00`));

export function AttendanceView({ date, day, month }: { date: string; day: AttendanceRow[]; month: AttendanceSummary[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(day);
  const [dirty, setDirty] = useState(false);
  const { pending, run } = useAction();
  const today = isoDate();

  const set = (staffId: number, patch: Partial<AttendanceRow>) => {
    setRows((rs) => rs.map((r) => (r.staffId === staffId ? { ...r, ...patch } : r)));
    setDirty(true);
  };
  const go = (d: string) => {
    if (dirty && !confirm('You have unsaved attendance changes. Leave this day without saving?')) return;
    router.push(`/payroll/attendance?date=${d}`);
  };
  const markAll = (status: AttendanceStatus) => {
    setRows((rs) =>
      rs.map((r) => ({
        ...r,
        status,
        checkIn: status === 'Present' || status === 'Half Day' ? r.checkIn : null,
        checkOut: status === 'Present' || status === 'Half Day' ? r.checkOut : null,
      })),
    );
    setDirty(true);
  };
  const save = () =>
    run(
      () =>
        saveAttendance(
          date,
          rows.map(({ staffId, status, checkIn, checkOut, note }) => ({ staffId, status, checkIn, checkOut, note })),
        ),
      () => setDirty(false),
    );

  const counts = Object.fromEntries(ATTENDANCE_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<AttendanceStatus, number>;
  const notMarked = rows.filter((r) => !r.status).length;

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => go(shiftDate(date, -1))} className={btn('secondary', 'sm')} title="Previous day">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && go(e.target.value)}
            className={`${inputCls} w-auto py-1.5 text-sm font-semibold`}
          />
          <button onClick={() => go(shiftDate(date, 1))} disabled={date >= today} className={btn('secondary', 'sm')} title="Next day">
            <ChevronRight className="h-4 w-4" />
          </button>
          {date !== today && (
            <button onClick={() => go(today)} className="text-xs font-medium text-blue-600 hover:underline">
              Today
            </button>
          )}
          <span className="ml-2 text-xs text-slate-500">
            <strong className="text-emerald-700">{counts.Present}</strong> present • <strong className="text-amber-600">{counts['Half Day']}</strong> half day •{' '}
            <strong className="text-rose-600">{counts.Absent}</strong> absent • <strong className="text-blue-600">{counts.Leave}</strong> leave
            {notMarked > 0 && (
              <>
                {' '}
                • <strong className="text-slate-700">{notMarked}</strong> not marked
              </>
            )}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => markAll('Present')} className={btn('secondary', 'sm')}>
            <CalendarCheck className="h-3.5 w-3.5" /> Mark all present
          </button>
          <button onClick={save} disabled={pending || !dirty} className={btn('success')}>
            <Save className="h-4 w-4" /> {pending ? 'Saving…' : dirty ? 'Save Attendance' : 'Saved'}
          </button>
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3">Attendance</th>
                <th className="px-4 py-3">
                  Check-in <span className="font-normal normal-case text-slate-400">(optional)</span>
                </th>
                <th className="px-4 py-3">
                  Check-out <span className="font-normal normal-case text-slate-400">(optional)</span>
                </th>
                <th className="px-4 py-3">
                  Note <span className="font-normal normal-case text-slate-400">(optional)</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {rows.length === 0 && <EmptyRow colSpan={5}>No active staff — add them on the Staff &amp; Payroll page.</EmptyRow>}
              {rows.map((r) => {
                const atWork = r.status === 'Present' || r.status === 'Half Day';
                return (
                  <tr key={r.staffId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{r.name}</div>
                      <div className="text-xs text-slate-500">{r.role}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {ATTENDANCE_STATUSES.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => set(r.staffId, { status: r.status === s ? null : s })}
                            title={r.status === s ? 'Click again to clear' : undefined}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                              r.status === s ? STATUS_STYLE[s].on : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {STATUS_STYLE[s].label}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="time"
                        value={r.checkIn ?? ''}
                        disabled={!atWork}
                        onChange={(e) => set(r.staffId, { checkIn: e.target.value || null })}
                        className={`${inputCls} w-28 py-1 text-xs`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="time"
                        value={r.checkOut ?? ''}
                        disabled={!atWork}
                        onChange={(e) => set(r.staffId, { checkOut: e.target.value || null })}
                        className={`${inputCls} w-28 py-1 text-xs`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        value={r.note ?? ''}
                        maxLength={255}
                        onChange={(e) => set(r.staffId, { note: e.target.value })}
                        placeholder="Optional"
                        className={`${inputCls} min-w-40 py-1 text-xs`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Colour-coded chart of the day and the month — read-only. */}
      <AttendanceChart date={date} dayCounts={counts} notMarked={notMarked} month={month} />

      <div className={`${cardCls} overflow-hidden`}>
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            Monthly Summary — {monthLabel(date.slice(0, 7))}
            <InfoTip>Days worked = Present + ½ Half Day (used as working days in Staff &amp; Payroll).</InfoTip>
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3 text-center">Present</th>
                <th className="px-4 py-3 text-center">Half Day</th>
                <th className="px-4 py-3 text-center">Absent</th>
                <th className="px-4 py-3 text-center">Leave</th>
                <th className="px-4 py-3 text-right">Days Worked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {month.length === 0 && <EmptyRow colSpan={6}>No staff.</EmptyRow>}
              {month.map((m) => (
                <tr key={m.staffId}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{m.name}</td>
                  <td className="px-4 py-2.5 text-center font-semibold text-emerald-700">{m.present}</td>
                  <td className="px-4 py-2.5 text-center text-amber-600">{m.halfDay}</td>
                  <td className="px-4 py-2.5 text-center text-rose-600">{m.absent}</td>
                  <td className="px-4 py-2.5 text-center text-blue-600">{m.leave}</td>
                  <td className="px-4 py-2.5 text-right font-bold text-slate-900">{m.daysWorked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
