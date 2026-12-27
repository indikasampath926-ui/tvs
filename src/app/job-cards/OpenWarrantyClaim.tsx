'use client';

import { useState } from 'react';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { openWarrantyClaim } from '@/actions/warranty-claims';
import { ModalFooter, Plate, inputCls, labelCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { PartPicker } from '@/components/PartPicker';
import type { JobCard, Part, Supplier } from '@/lib/types';
import type { ClaimPartInput } from '@/lib/warranty-stock';

const emptyLine = (): ClaimPartInput => ({ partId: null, sku: '', partName: '', qty: 1 });

/** Replacement part lines (catalog part or typed Part No. + name, and qty) — shared by "open claim" and "order more". */
export function ClaimPartLines({ parts, lines, onChange }: { parts: Part[]; lines: ClaimPartInput[]; onChange: (l: ClaimPartInput[]) => void }) {
  const set = (i: number, patch: Partial<ClaimPartInput>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      {lines.map((l, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/40 p-2.5">
          {/* Row 1: search the catalog across the full width, so long names and Part Nos. show in full. */}
          <div className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-center text-xs font-semibold text-slate-400">{i + 1}</span>
            <PartPicker
              parts={parts}
              value={l.partId}
              className="min-w-0 flex-1"
              onChange={(p) => set(i, { partId: p?.id ?? null, sku: p ? p.sku : l.sku, partName: p ? p.name : l.partName })}
            />
            <button
              type="button"
              onClick={() => onChange(lines.length > 1 ? lines.filter((_, j) => j !== i) : [emptyLine()])}
              className="shrink-0 rounded-lg p-2 text-rose-600 hover:bg-rose-50"
              title="Remove this line"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          {/* Row 2: what is ordered (filled from the catalog part, or typed for a part not in the catalog). */}
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2 pl-7 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_5rem] sm:pr-10">
            <label className="col-span-2 block sm:col-span-1">
              <span className="mb-0.5 block text-[10px] font-medium text-slate-500">Part No.</span>
              <input value={l.sku} onChange={(e) => set(i, { sku: e.target.value.toUpperCase() })} maxLength={40} placeholder="Part No." title={l.sku} className={`${inputCls} font-mono`} />
            </label>
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-medium text-slate-500">Part name</span>
              <input value={l.partName} onChange={(e) => set(i, { partName: e.target.value })} maxLength={150} placeholder="Part name" title={l.partName} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-medium text-slate-500">Qty</span>
              <input type="number" min={1} step={1} value={l.qty} onChange={(e) => set(i, { qty: Number(e.target.value) })} aria-label="Quantity" className={inputCls} />
            </label>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...lines, emptyLine()])} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline">
        <Plus className="h-3.5 w-3.5" /> Add another part
      </button>
    </div>
  );
}

/** The parts lines that have something in them. */
export const filledLines = (lines: ClaimPartInput[]) => lines.filter((l) => l.partId || l.sku.trim() || l.partName.trim());

/**
 * Job card → "Warranty": captures the Bike No from the job card, links the warranty claim (warranty no., fault, supplier)
 * and orders the replacement parts — they wait in Spare Parts → Replacement Stock as "On Order" until received.
 */
export function OpenWarrantyClaimForm({ job, parts, suppliers, onClose }: { job: JobCard; parts: Part[]; suppliers: Supplier[]; onClose: () => void }) {
  const { pending, run } = useAction();
  const [warrantyNo, setWarrantyNo] = useState('');
  const [fault, setFault] = useState(job.reportedIssues.slice(0, 255));
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [lines, setLines] = useState<ClaimPartInput[]>([emptyLine()]);
  const [remark, setRemark] = useState('');
  const ordered = filledLines(lines);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => openWarrantyClaim(job.id, { warrantyNo, fault, supplierId, parts: ordered, remark }), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-violet-200 bg-violet-50/50 p-3 text-sm">
        <ShieldCheck className="h-5 w-5 text-violet-600" />
        <span className="text-slate-600">Bike No</span>
        <Plate>{job.plateNumber}</Plate>
        <span className="text-xs text-slate-500">
          {job.makeModel} • {job.customerName} • {job.jobNumber}
        </span>
        <InfoTip>The Bike No is taken from this job card and saved on the claim. The claim and its replacement parts stay linked to this bike.</InfoTip>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>
            Warranty No. <InfoTip>The manufacturer / dealer warranty (claim) number. It can be added later on the claim.</InfoTip>
          </label>
          <input value={warrantyNo} onChange={(e) => setWarrantyNo(e.target.value)} maxLength={60} placeholder="e.g. TVS-WC-12345" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>
            Supplier <InfoTip>Where the claim and the replacement order go.</InfoTip>
          </label>
          <select value={supplierId ?? ''} onChange={(e) => setSupplierId(Number(e.target.value) || null)} className={inputCls}>
            <option value="">— None —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className={labelCls}>Fault / Complaint</label>
        <input value={fault} onChange={(e) => setFault(e.target.value)} maxLength={255} className={inputCls} />
      </div>

      <div>
        <label className={labelCls}>
          Replacement parts to order{' '}
          <InfoTip>
            Each line is ordered for this claim and waits in Spare Parts → Replacement Stock as <strong>On Order</strong>. When it arrives, press{' '}
            <strong>Receive</strong> — it goes into Replacement Stock, never into Retail Stock, and can&apos;t be sold. Leave empty if nothing is ordered yet.
          </InfoTip>
        </label>
        <ClaimPartLines parts={parts} lines={lines} onChange={setLines} />
      </div>
      <div>
        <label className={labelCls}>Remark (optional)</label>
        <input value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={500} placeholder="e.g. Customer informed; part sent with the claim" className={inputCls} />
      </div>
      <ModalFooter
        onCancel={onClose}
        submitLabel={`Move to Warranty${ordered.length ? ` & order ${ordered.length} part${ordered.length === 1 ? '' : 's'}` : ''}`}
        pending={pending}
        disabled={ordered.some((l) => !l.sku.trim() || !l.partName.trim() || !(l.qty >= 1))}
      />
    </form>
  );
}
