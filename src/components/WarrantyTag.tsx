import { warrantyOf } from '@/lib/format';

/** Small tag on a spare part: "🛡 6 months" when it has a warranty, a grey "No warranty" when it doesn't. */
export function WarrantyTag({ warranty, className = '' }: { warranty: string | null | undefined; className?: string }) {
  const w = warrantyOf(warranty);
  return w ? (
    <span
      title="Warranty"
      className={`inline-block rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-violet-700 ring-1 ring-violet-200 ${className}`}
    >
      🛡 {w}
    </span>
  ) : (
    <span className={`inline-block rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-slate-500 ${className}`}>
      No warranty
    </span>
  );
}
