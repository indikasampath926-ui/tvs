'use client';

import Link from 'next/link';
import { Banknote, PackageOpen, TrendingUp, Truck, Wrench } from 'lucide-react';

const TYPES = [
  { type: 'sales', label: 'Sales & Income', icon: TrendingUp },
  { type: 'expenses', label: 'Cash Ledger', icon: Banknote },
  { type: 'parts', label: 'Parts Sold', icon: PackageOpen },
  { type: 'purchases', label: 'Supplier Purchases', icon: Truck },
  { type: 'labour', label: 'Labour', icon: Wrench },
] as const;

/** Which report is shown; keeps the chosen date range when switching. */
export function ReportTypeTabs({ type, from, to }: { type: string; from: string; to: string }) {
  return (
    <div className="no-print flex flex-wrap gap-2">
      {TYPES.map(({ type: t, label, icon: Icon }) => (
        <Link
          key={t}
          href={`/reports?type=${t}&from=${from}&to=${to}`}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            t === type ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
          {label}
        </Link>
      ))}
    </div>
  );
}
