'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  BadgeDollarSign,
  ShieldCheck,
  BarChart3,
  BellRing,
  BookOpen,
  CircleHelp,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Settings as SettingsIcon,
  ShoppingCart,
  Landmark,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { logout } from '@/actions/auth';
import { GARAGE } from '@/lib/config';
import { moduleForPath, hasPerm } from '@/lib/permissions';
import { PermissionsProvider, type ShellUser } from './Permissions';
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
      {
        href: '/',
        label: 'Dashboard',
        icon: LayoutDashboard,
        title: 'Dashboard Overview',
        subtitle: 'Real-time workshop operations, billing & inventory status',
      },
    ],
  },
  {
    section: 'Workshop Operations',
    items: [
      {
        href: '/reminders',
        label: 'Service Reminders',
        icon: BellRing,
        title: 'Service Reminders',
        subtitle: '',
        badge: 'dueReminders',
        badgeClass: 'bg-rose-500/20 text-rose-300',
      },
      { href: '/customers', label: 'Bike Registration', icon: Users, title: 'Customer & Bike Registration', subtitle: '' },
      {
        href: '/job-cards',
        label: 'Job Cards',
        icon: ClipboardList,
        title: 'Job Cards',
        subtitle: '',
        badge: 'activeJobs',
        badgeClass: 'bg-blue-500/20 text-blue-300',
      },
      {
        href: '/job-cards/warranty',
        label: 'Warranty Claims',
        icon: ShieldCheck,
        title: 'Warranty Claims',
        subtitle: 'Warranty numbers, Send / Complete / Return dates, replacement parts and remarks',
      },
      {
        href: '/quotations',
        label: 'Quotations & Estimates',
        icon: FileSpreadsheet,
        title: 'Quotations & Repair Estimates',
        subtitle: 'Create itemized estimates and convert directly into job cards',
      },
    ],
  },
  {
    section: 'Finance & Stock',
    items: [
      // Parts: sales, stock and supplier invoices side by side.
      { href: '/parts-sales', label: 'Parts Sales', icon: ShoppingCart, title: 'Spare Parts Sales', subtitle: '' },
      {
        href: '/inventory',
        label: 'Spare Parts Stock',
        icon: Package,
        title: 'Spare Parts Inventory',
        subtitle: '',
        badge: 'lowStock',
        badgeClass: 'bg-rose-500/20 text-rose-300',
      },
      { href: '/inventory/purchases', label: 'Purchases', icon: FileText, title: 'Purchases', subtitle: '' },
      { href: '/bank-ledger', label: 'Bank Ledger', icon: Landmark, title: 'Bank Ledger', subtitle: '' },
      { href: '/cash-book', label: 'Cash Ledger', icon: BookOpen, title: 'Cash Ledger', subtitle: '' },
      {
        href: '/billing',
        label: 'Credit Ledger',
        icon: Receipt,
        title: 'Credit Ledger',
        subtitle: '',
        badge: 'creditInvoices',
        badgeClass: 'bg-amber-500/20 text-amber-300',
      },
    ],
  },
  {
    section: 'Administration',
    items: [
      {
        href: '/payroll',
        label: 'Staff & Payroll',
        icon: BadgeDollarSign,
        title: 'Staff Attendance & Payroll',
        subtitle: 'Calculate monthly base pay, overtime, job commissions & salary advances',
      },
    ],
  },
  {
    section: 'Settings',
    // One menu item; System Users, Service Types, Suppliers and Activity History are tabs on the Settings page.
    items: [
      {
        href: '/approvals',
        label: 'Approvals',
        icon: ShieldCheck,
        title: 'Approvals',
        subtitle: 'Staff edits and deletes waiting for an Admin',
        badge: 'pendingApprovals',
        badgeClass: 'bg-amber-500/20 text-amber-300',
      },
      { href: '/settings', label: 'Settings', icon: SettingsIcon, title: 'Settings', subtitle: '' },
      { href: '/reports', label: 'Reports', icon: BarChart3, title: 'Reports', subtitle: '' },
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

function matchesPath(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/');
}

/** The menu item for this page: the longest matching link wins (/inventory/purchases is Purchases, not Spare Parts). */
function activeHref(pathname: string) {
  return ALL_ITEMS.filter((i) => matchesPath(pathname, i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

export function AppShell({ counts, user, children }: { counts: NavCounts | null; user: ShellUser | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Menu shows only sections this user may view (Settings also opens for someone who may only manage System Users).
  const canOpen = (href: string) => {
    // Everyone signed in has Approvals (Admins review there; others follow their own requests).
    if (href === '/approvals') return !!user;
    const m = moduleForPath(href);
    if (!user || !m) return false;
    return hasPerm(user.permissions, m) || (href === '/settings' && hasPerm(user.permissions, 'users'));
  };
  const nav = NAV.map((g) => ({ ...g, items: g.items.filter((i) => canOpen(i.href)) })).filter((g) => g.items.length > 0);
  const initials = (user?.name ?? '?')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const signOut = async () => {
    await logout();
    window.location.href = '/login';
  };
  const current =
    pathname === '/help'
      ? { title: 'Help', subtitle: `User manual — how to use ${GARAGE.shortName}` }
      : (ALL_ITEMS.find((i) => i.href === activeHref(pathname)) ?? ALL_ITEMS[0]);

  useEffect(() => setOpen(false), [pathname]);

  // The sign-in page has no menu.
  if (pathname === '/login') return <>{children}</>;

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
              <span className="block text-base leading-none font-bold tracking-tight text-white">{GARAGE.shortName}</span>
              <span className="text-[11px] font-medium tracking-wide text-slate-400">GARAGE ERP • LKR</span>
            </div>
          </div>
          <button onClick={() => setOpen(false)} className="p-1 text-slate-400 hover:text-white lg:hidden">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4 text-sm font-medium">
          {nav.map((group, gi) => (
            <div key={gi} className="space-y-1">
              {group.section && <div className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{group.section}</div>}
              {group.items.map((item) => {
                const active = item.href === activeHref(pathname);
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
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-white">{user?.name ?? 'Not signed in'}</p>
              <p className="text-[11px] text-slate-400">{user ? `${user.role} • @${user.username}` : ''}</p>
            </div>
            {user && (
              <button onClick={signOut} title="Sign out" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
                <LogOut className="h-4 w-4" />
              </button>
            )}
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
            <Link
              href="/help"
              title="Help — User Manual"
              aria-label="Help — User Manual"
              className={`rounded-lg p-2 transition-colors hover:bg-slate-100 ${pathname === '/help' ? 'bg-blue-50 text-blue-600' : 'text-slate-500'}`}
            >
              <CircleHelp className="h-5 w-5" />
            </Link>
          </div>
        </header>

        <main className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
          <PermissionsProvider user={user}>{children}</PermissionsProvider>
        </main>
      </div>
    </div>
  );
}
