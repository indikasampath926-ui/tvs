'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Bell, Phone } from 'lucide-react';
import { listDueReminders } from '@/actions/reminders';
import { isoDate } from '@/lib/format';
import type { ServiceReminder } from '@/lib/types';

/** 🔔 in the top bar: how many service reminders are due (today or overdue), with the list on click. */
export function ReminderBell({ count }: { count: number }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<ServiceReminder[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const today = isoDate();

  // Load the due reminders each time the panel opens (so it's always current).
  useEffect(() => {
    if (!open) return;
    let alive = true;
    listDueReminders()
      .then((r) => alive && setList(r))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [open]);

  // Close when clicking anywhere else.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={count ? `${count} service reminder${count === 1 ? '' : 's'} due` : 'No service reminders due'}
        className={`relative rounded-lg p-2 transition-colors hover:bg-slate-100 ${count ? 'text-amber-600' : 'text-slate-500'}`}
      >
        <Bell className="h-5 w-5" />
        {count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <p className="text-sm font-semibold text-slate-900">Service Reminders</p>
            <p className="text-[11px] text-slate-500">Due today or overdue</p>
          </div>
          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {list === null && <p className="px-4 py-6 text-center text-xs text-slate-400">Loading…</p>}
            {list?.length === 0 && <p className="px-4 py-6 text-center text-xs text-slate-400">No service reminders due. 🎉</p>}
            {list?.map((r) => {
              const overdue = r.reminderDate < today;
              return (
                <Link key={r.id} href="/reminders" onClick={() => setOpen(false)} className="block px-4 py-2.5 hover:bg-slate-50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-900">{r.plateNumber}</span>
                    <span className={`text-[11px] font-semibold ${overdue ? 'text-rose-600' : 'text-amber-700'}`}>
                      {overdue ? `Overdue · ${r.reminderDate}` : 'Today'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-800">
                    {r.customerName} <span className="font-normal text-slate-500">· {r.makeModel}</span>
                  </p>
                  {r.customerPhone && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Phone className="h-3 w-3" /> {r.customerPhone}
                    </p>
                  )}
                </Link>
              );
            })}
          </div>
          <Link
            href="/reminders"
            onClick={() => setOpen(false)}
            className="block border-t border-slate-100 bg-slate-50 px-4 py-2 text-center text-xs font-medium text-blue-600 hover:bg-slate-100"
          >
            View all reminders →
          </Link>
        </div>
      )}
    </div>
  );
}
