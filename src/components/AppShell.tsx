'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  BadgeDollarSign,
  BellRing,
  BookOpen,
  ClipboardList,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Menu,
  Package,
  Receipt,
  ShoppingCart,
  Tags,
  Truck,
  UserCog,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { CURRENT_USER } from '@/lib/config';
import { ReminderBell } from './ReminderBell';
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
      { href: '/reminders', label: 'Service Reminders', icon: BellRing, title: 'Service Reminders', subtitle: '', badge: 'dueReminders', badgeClass: 'bg-rose-500/20 text-rose-300' },
      { href: '/customers', label: 'Bike Registration', icon: Users, title: 'Customer & Bike Registration', subtitle: '' },
      { href: '/job-cards', label: 'Job Cards & POS', icon: ClipboardList, title: 'Job Cards & POS', subtitle: '', badge: 'activeJobs', badgeClass: 'bg-blue-500/20 text-blue-300' },
      { href: '/quotations', label: 'Quotations & Estimates', icon: FileSpreadsheet, title: 'Quotations & Repair Estimates', subtitle: 'Create itemized estimates and convert directly into job cards' },
    ],
  },
  {
    section: 'Finance & Stock',
    items: [
      { href: '/parts-sales', label: 'Parts Sales', icon: ShoppingCart, title: 'Spare Parts Sales', subtitle: '' },
      { href: '/cash-book', label: 'Cash Book', icon: BookOpen, title: 'Cash Book — Daily Expenses', subtitle: '' },
      { href: '/billing', label: 'Credit Ledger', icon: Receipt, title: 'Credit Ledger', subtitle: '', badge: 'creditInvoices', badgeClass: 'bg-amber-500/20 text-amber-300' },
      { href: '/inventory', label: 'Spare Parts', icon: Package, title: 'Spare Parts Inventory', subtitle: '', badge: 'lowStock', badgeClass: 'bg-rose-500/20 text-rose-300' },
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
      { href: '/settings/users', label: 'System Users', icon: UserCog, title: 'Settings — System Users', subtitle: '' },
      { href: '/settings/service-categories', label: 'Service Categories', icon: Tags, title: 'Settings — Service Categories', subtitle: '' },
      { href: '/settings/suppliers', label: 'Suppliers', icon: Truck, title: 'Settings — Suppliers', subtitle: '' },
      { href: '/settings/activity-log', label: 'Activity History', icon: History, title: 'Settings — Activity History', subtitle: '' },
    ],
  },
];

const ALL_ITEMS = NAV.flatMap((g) => g.items);

const TZ = 'Asia/Colombo';
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });

/** Current Sri Lanka date & time, ticking every second. Renders nothing until mounted to avoid a hydration mismatch. */
function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!now) return null;
  return (
    <div className="text-right leading-tight">
      <div className="text-sm font-semibold text-slate-900 tabular-nums">{timeFmt.format(now)}</div>
      <div className="text-[11px] text-slate-500">{dateFmt.format(now)}</div>
    </div>
  );
}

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
              {current.subtitle && <p className="hidden text-xs text-slate-500 sm:block">{current.subtitle}</p>}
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
            <LiveClock />
            <ReminderBell count={counts?.dueReminders ?? 0} />
          </div>
        </header>

        <main className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
