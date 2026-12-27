'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bike, Building2, History, Landmark, Tags, Truck, UserCog, Wallet } from 'lucide-react';
import { useCan } from '@/components/Permissions';

const TABS = [
  { href: '/settings/users', label: 'System Users', icon: UserCog },
  { href: '/settings/service-categories', label: 'Service Types', icon: Tags },
  { href: '/settings/bike-models', label: 'Bike Models', icon: Bike },
  { href: '/settings/suppliers', label: 'Suppliers', icon: Truck },
  { href: '/settings/cash-categories', label: 'Cash Categories', icon: Wallet },
  { href: '/settings/bank-categories', label: 'Bank Categories', icon: Landmark },
  { href: '/settings/activity-log', label: 'Activity History', icon: History },
  { href: '/settings/business', label: 'Business Profile', icon: Building2 },
];

export function SettingsTabs() {
  const pathname = usePathname();
  const can = useCan();
  // System Users needs its own privilege; the other tabs need Settings.
  const tabs = TABS.filter((t) => can(t.href === '/settings/users' ? 'users' : 'settings'));
  return (
    <div className="flex gap-1 border-b border-slate-200">
      {tabs.map(({ href, label, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
              active ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        );
      })}
    </div>
  );
}
