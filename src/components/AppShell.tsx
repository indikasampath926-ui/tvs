'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  BadgeDollarSign,
  ClipboardList,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Menu,
  Package,
  Plus,
  Receipt,
  UserCog,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { CURRENT_USER } from '@/lib/config';
import type { NavCounts } from '@/lib/types';

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  badge?: keyof NavCounts;
  badgeClass?: string;
};

const NAV: { section?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: '/', label: 'Dashboard', icon: LayoutDashboard, title: 'Dashboard Overview', subtitle: 'Real-time workshop operations, billing & inventory status' },
    ],
  },
  {
    section: 'Workshop Operations',
    items: [
      { href: '/customers', label: 'Customers & Bikes', icon: Users, title: 'Customer & Bike Registration', subtitle: 'Manage bike owners, Sri Lankan registration plates & service history' },
      { href: '/job-cards', label: 'Job Cards & Repairs', icon: ClipboardList, title: 'Job Cards & Workshop Repairs', subtitle: 'Track repair workflows, mechanic assignments, spare parts & labor', badge: 'activeJobs', badgeClass: 'bg-blue-500/20 text-blue-300' },
      { href: '/quotations', label: 'Quotations & Estimates', icon: FileSpreadsheet, title: 'Quotations & Repair Estimates', subtitle: 'Create itemized estimates and convert directly into job cards' },
    ],
  },
  {
    section: 'Finance & Stock',
    items: [
      { href: '/billing', label: 'Billing & Credit Ledger', icon: Receipt, title: 'Billing, POS & Credit Ledger', subtitle: 'Generate invoices with auto stock deduction & track customer credit balances', badge: 'creditInvoices', badgeClass: 'bg-amber-500/20 text-amber-300' },
      { href: '/inventory', label: 'Spare Parts & Oil', icon: Package, title: 'Spare Parts & Engine Oil Inventory', subtitle: 'Monitor stock levels, SKU pricing & low-stock reorder alerts', badge: 'lowStock', badgeClass: 'bg-rose-500/20 text-rose-300' },
    ],
  },
  {
    section: 'Administration',
    items: [
      { href: '/payroll', label: 'Staff & Payroll', icon: BadgeDollarSign, title: 'Staff Attendance & Payroll', subtitle: 'Calculate monthly base pay, overtime, job commissions & salary advances' },
    ],
  },
  {
    section: 'Settings',
    items: [
      { href: '/settings/users', label: 'System Users', icon: UserCog, title: 'Settings — System Users', subtitle: 'Create and manage the people who can sign in, their roles and passwords' },
      { href: '/settings/activity-log', label: 'Activity History', icon: History, title: 'Settings — Activity History', subtitle: 'Complete chronological audit trail of all workshop operations' },
    ],
  },
];

const ALL_ITEMS = NAV.flatMap((g) => g.items);

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/');
}

export function AppShell({ counts, children }: { counts: NavCounts | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const current = ALL_ITEMS.find((i) => isActive(pathname, i.href)) ?? ALL_ITEMS[0];

  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="flex h-screen overflow-hidden">
      {open && <div onClick={() => setOpen(false)} className="fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-xs lg:hidden" />}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-300 transition-transform duration-200 lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-800 bg-slate-950/40 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
              <Wrench className="h-4 w-4" />
            </div>
            <div>
              <span className="block text-base leading-none font-bold tracking-tight text-white">MotoCare Pro</span>
              <span className="text-[11px] font-medium tracking-wide text-slate-400">GARAGE ERP • LKR</span>
            </div>
          </div>
          <button onClick={() => setOpen(false)} className="p-1 text-slate-400 hover:text-white lg:hidden">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4 text-sm font-medium">
          {NAV.map((group, gi) => (
            <div key={gi} className="space-y-1">
              {group.section && (
                <div className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{group.section}</div>
              )}
              {group.items.map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 transition-colors ${
                      active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </span>
                    {item.badge && counts && (
                      <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${item.badgeClass}`}>{counts[item.badge]}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800 bg-slate-950/30 p-3">
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-xs font-semibold text-white">
              {CURRENT_USER.initials}
            </div>
            <div>
              <p className="text-xs font-semibold text-white">{CURRENT_USER.name}</p>
              <p className="text-[11px] text-slate-400">{CURRENT_USER.role}</p>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button onClick={() => setOpen(true)} className="-ml-2 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden">
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">{current.title}</h1>
              <p className="hidden text-xs text-slate-500 sm:block">{current.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium md:inline-flex ${
                counts ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${counts ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              {counts ? 'MySQL Connected' : 'Database Offline'}
            </span>
            <Link
              href="/job-cards?new=1"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white shadow-xs transition-colors hover:bg-blue-700 sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              <span>New Job Card</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
