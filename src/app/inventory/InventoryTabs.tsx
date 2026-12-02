'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FileText, Package } from 'lucide-react';

const TABS = [
  { href: '/inventory', label: 'Parts', icon: Package, exact: true },
  { href: '/inventory/purchases', label: 'Supplier Invoices', icon: FileText, exact: false },
];

/** Spare Parts section: Parts | Supplier Invoices. */
export function InventoryTabs() {
  const pathname = usePathname();
  return (
    <div className="flex gap-1 border-b border-slate-200">
      {TABS.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href);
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
