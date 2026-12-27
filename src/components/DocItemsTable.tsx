import { formatLKR, lineTotal, warrantyOf } from '@/lib/format';
import type { InvoiceWarrantyPart, LineItem } from '@/lib/types';

/**
 * The customer sees each spare part, but all labour as one "Labour Charges" line with the total.
 * (Each labour line — e.g. per mechanic — is still stored separately on the job card / invoice.)
 */
export function forCustomer(items: LineItem[]): LineItem[] {
  const parts = items.filter((i) => i.type !== 'labor');
  const labor = items.filter((i) => i.type === 'labor');
  if (labor.length === 0) return parts;
  const gross = labor.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const discount = labor.reduce((s, i) => s + (Number(i.discount) || 0), 0);
  return [...parts, { type: 'labor', partId: null, name: 'Labour Charges', qty: 1, unitPrice: gross, discount }];
}

/** Item table used on printable quotations and invoices. */
export function DocItemsTable({ items: allItems, warrantyParts = [] }: { items: LineItem[]; warrantyParts?: InvoiceWarrantyPart[] }) {
  const items = forCustomer(allItems);
  return (
    <table className="w-full border-collapse text-left text-xs">
      <thead>
        <tr className="border-b-2 border-slate-200 text-slate-500 uppercase">
          <th className="py-2">#</th>
          <th className="py-2">Description</th>
          <th className="py-2 text-center">Qty</th>
          <th className="py-2 text-right">Unit Price</th>
          <th className="py-2 text-right">Discount</th>
          <th className="py-2 text-right">Total</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {items.map((item, idx) => (
          <tr key={idx}>
            <td className="py-2.5 pr-1 text-slate-400">{idx + 1}</td>
            <td className="py-2.5 pr-2 font-medium text-slate-900">
              {item.name}
              {warrantyOf(item.warranty) && (
                <span className="block text-[10px] font-normal text-slate-500">Warranty: {warrantyOf(item.warranty)}</span>
              )}
            </td>
            <td className="py-2.5 text-center">{item.qty}</td>
            <td className="py-2.5 pl-2 text-right whitespace-nowrap">{formatLKR(item.unitPrice)}</td>
            <td className="py-2.5 pl-2 text-right whitespace-nowrap text-rose-600">{item.discount ? `- ${formatLKR(item.discount)}` : '-'}</td>
            <td className="py-2.5 pl-2 text-right font-semibold whitespace-nowrap">{formatLKR(lineTotal(item))}</td>
          </tr>
        ))}
        {/* Warranty replacement parts: on the bill free of charge. */}
        {warrantyParts.map((p, i) => (
          <tr key={`w${p.id}`}>
            <td className="py-2.5 pr-1 text-slate-400">{items.length + i + 1}</td>
            <td className="py-2.5 pr-2 font-medium text-slate-900">
              {p.partName}
              <span className="block text-[10px] font-normal text-violet-700">Warranty Replacement{p.warrantyNo ? ` • No. ${p.warrantyNo}` : ''}</span>
            </td>
            <td className="py-2.5 text-center">{p.qty}</td>
            <td className="py-2.5 pl-2 text-right whitespace-nowrap">{formatLKR(0)}</td>
            <td className="py-2.5 pl-2 text-right whitespace-nowrap text-slate-400">-</td>
            <td className="py-2.5 pl-2 text-right font-semibold whitespace-nowrap">{formatLKR(0)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TotalRow({ label, value, className = 'text-slate-600' }: { label: string; value: string; className?: string }) {
  return (
    <div className={`flex justify-between ${className}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
