import Link from 'next/link';
import { Package, ShieldCheck } from 'lucide-react';
import { InfoTip } from '@/components/InfoTip';

/** The two stock pools of Spare Parts: Retail Stock (sold, billed) and Warranty Replacement Stock (claim parts, never sold). */
export function StockPoolTabs({ active, warrantyInStock }: { active: 'retail' | 'warranty'; warrantyInStock: number }) {
  const tab = (on: boolean) =>
    `-mb-px inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
      on ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
    }`;
  return (
    <div className="mb-4 flex items-center gap-1 border-b border-slate-200">
      <Link href="/inventory" className={tab(active === 'retail')}>
        <Package className="h-4 w-4" /> Retail Stock
      </Link>
      <Link href="/inventory/warranty" className={tab(active === 'warranty')}>
        <ShieldCheck className="h-4 w-4" /> Replacement Stock
        {warrantyInStock > 0 && <span className="rounded-full bg-violet-100 px-1.5 text-[11px] font-semibold text-violet-700">{warrantyInStock}</span>}
      </Link>
      <span className="ml-1">
        <InfoTip width="max-w-sm">
          <strong>Retail Stock</strong> is what you sell: it appears on job cards, invoices and parts sales. <strong>Replacement Stock</strong>{' '}
          holds warranty replacement parts — ordered when a job card goes to Warranty, routed here when received. Each is linked to its claim and bike, is never sold or billed, and is not counted or listed in
          Retail Stock.
        </InfoTip>
      </span>
    </div>
  );
}
