'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, MessageSquarePlus, PackageOpen, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { addClaimParts, addClaimRemark, deleteWarrantyClaim, updateWarrantyClaim } from '@/actions/warranty-claims';
import { Badge, EmptyRow, Modal, Plate, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { useCan } from '@/components/Permissions';
import { InfoTip } from '@/components/InfoTip';
import { downloadCsv } from '@/lib/csv';
import { formatDateTime, isoDate } from '@/lib/format';
import type { Part, Supplier } from '@/lib/types';
import {
  CLAIM_DATES,
  CLAIM_STATUSES,
  CLAIM_STATUS_HINT,
  claimDatesError,
  claimStatusFor,
  type ClaimPartInput,
  type ClaimStatus,
  type ClaimUpdateInput,
  type WarrantyClaim,
  type WarrantyItem,
  type WarrantyStatus,
} from '@/lib/warranty-stock';
import { ClaimPartLines, filledLines } from '../OpenWarrantyClaim';
import { ReceivePartForm } from '@/app/inventory/warranty/ReceivePartForm';

export const CLAIM_STATUS_CLS: Record<ClaimStatus, string> = {
  Open: 'border-amber-200 bg-amber-50 text-amber-800',
  Sent: 'border-blue-200 bg-blue-50 text-blue-700',
  Completed: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Returned: 'border-slate-200 bg-slate-100 text-slate-600',
  Rejected: 'border-rose-200 bg-rose-50 text-rose-700',
};
const PART_CLS: Record<WarrantyStatus, string> = {
  Ordered: 'border-amber-200 bg-amber-50 text-amber-700',
  'In Stock': 'border-violet-200 bg-violet-50 text-violet-700',
  Fitted: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Returned: 'border-slate-200 bg-slate-100 text-slate-600',
};
type Filter = 'active' | ClaimStatus | 'all';
const isActive = (s: ClaimStatus) => s !== 'Returned' && s !== 'Rejected';

/** Job Cards → Warranty Claims: every claim with its warranty no., lifecycle dates, replacement parts and remarks. */
export function WarrantyClaimsView({ claims, parts, suppliers, openId }: { claims: WarrantyClaim[]; parts: Part[]; suppliers: Supplier[]; openId: number | null }) {
  const [filter, setFilter] = useState<Filter>(openId ? 'all' : 'active');
  const [q, setQ] = useState('');
  const [openClaimId, setOpenClaimId] = useState<number | null>(openId);
  const open = claims.find((c) => c.id === openClaimId) ?? null;

  const count = (f: Filter) => (f === 'all' ? claims.length : f === 'active' ? claims.filter((c) => isActive(c.status)).length : claims.filter((c) => c.status === f).length);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    return claims.filter(
      (c) =>
        (filter === 'all' || (filter === 'active' ? isActive(c.status) : c.status === filter)) &&
        (!s ||
          [c.claimNumber, c.warrantyNo ?? '', c.jobNumber, c.plateNumber, c.customerName, c.customerPhone, c.fault ?? '', c.supplierName ?? '', ...c.parts.map((p) => `${p.sku} ${p.partName}`)]
            .join(' ')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .includes(s)),
    );
  }, [claims, filter, q]);

  const exportCsv = () =>
    downloadCsv(`warranty-claims-${isoDate()}.csv`, [
      ['Claim', 'Warranty No', 'Job Card', 'Bike No', 'Model', 'Customer', 'Phone', 'Fault', 'Supplier', 'Status', 'Send Date', 'Complete Date', 'Return Date', 'Parts', 'Opened', 'Opened By', 'Latest Remark'],
      ...shown.map((c) => [
        c.claimNumber,
        c.warrantyNo ?? '',
        c.jobNumber,
        c.plateNumber,
        c.makeModel,
        c.customerName,
        c.customerPhone,
        c.fault ?? '',
        c.supplierName ?? '',
        c.status,
        c.sendDate ?? '',
        c.completeDate ?? '',
        c.returnDate ?? '',
        c.parts.map((p) => `${p.qty} × ${p.partName} (${p.sku}) — ${p.status}`).join('; '),
        c.createdAt.slice(0, 10),
        c.createdBy,
        c.remarks.at(-1)?.remark ?? '',
      ]),
    ]);

  const filters: { key: Filter; label: string }[] = [
    { key: 'active', label: 'Active' },
    ...CLAIM_STATUSES.map((s) => ({ key: s as Filter, label: s })),
    { key: 'all', label: 'All' },
  ];

  return (
    <div className="space-y-4">
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-violet-600" /> Warranty Claims
              <InfoTip width="max-w-sm">
                A claim is opened by choosing <strong>Warranty</strong> as a job card&apos;s status: it captures the Bike No and orders the replacement parts.
                Received parts go into Spare Parts → <strong>Replacement Stock</strong> (never retail stock). Set the <strong>Send</strong>,{' '}
                <strong>Complete</strong> and <strong>Return</strong> dates as the claim moves on, and log remarks on how it was resolved.
              </InfoTip>
            </h2>
            <p className="text-xs text-slate-500">
              {count('active')} active • {claims.reduce((n, c) => n + c.parts.filter((p) => p.status === 'Ordered').length, 0)} part(s) on order
            </p>
          </div>
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Claim, warranty no, plate, customer, part…" className={`${inputCls} w-72 py-1.5 pl-8 text-xs`} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/job-cards" className={btn('secondary')}>
            Job Cards
          </Link>
          <button type="button" onClick={exportCsv} disabled={!shown.length} className={btn('secondary')}>
            <Download className="h-4 w-4" /> Excel
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            title={f.key in CLAIM_STATUS_HINT ? CLAIM_STATUS_HINT[f.key as ClaimStatus] : undefined}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${filter === f.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}
          >
            {f.label} ({count(f.key)})
          </button>
        ))}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Claim / Warranty No</th>
                <th className="px-4 py-3">Bike No</th>
                <th className="px-4 py-3">Job Card</th>
                <th className="px-4 py-3">Replacement Parts</th>
                <th className="px-4 py-3">Send</th>
                <th className="px-4 py-3">Complete</th>
                <th className="px-4 py-3">Return</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.length === 0 && (
                <EmptyRow colSpan={8}>
                  {claims.length === 0 ? 'No warranty claims yet — choose “Warranty” as a job card’s status to open one.' : 'Nothing matches this filter.'}
                </EmptyRow>
              )}
              {shown.map((c) => {
                const ordered = c.parts.filter((p) => p.status === 'Ordered').length;
                return (
                  <tr key={c.id} onClick={() => setOpenClaimId(c.id)} className="cursor-pointer align-top hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-blue-700">{c.claimNumber}</div>
                      <div className="text-[11px] text-slate-600">{c.warrantyNo ? `Warranty ${c.warrantyNo}` : <span className="text-amber-700">No warranty no.</span>}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Plate>{c.plateNumber}</Plate>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {c.makeModel} • {c.customerName}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <div className="font-semibold text-slate-800">{c.jobNumber}</div>
                      <div className="text-[11px] text-slate-500">{c.jobStatus}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {c.parts.length === 0 ? (
                        <span className="text-slate-400">None ordered</span>
                      ) : (
                        <>
                          {c.parts.length} part{c.parts.length === 1 ? '' : 's'}
                          {ordered > 0 && <span className="ml-1 font-semibold text-amber-700">({ordered} on order)</span>}
                          <div className="max-w-xs truncate text-[11px] text-slate-500">{c.parts.map((p) => p.partName).join(', ')}</div>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{c.sendDate ?? '—'}</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{c.completeDate ?? '—'}</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{c.returnDate ?? '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span title={CLAIM_STATUS_HINT[c.status]}>
                        <Badge cls={CLAIM_STATUS_CLS[c.status]}>{c.status}</Badge>
                      </span>
                      {c.remarks.length > 0 && <div className="mt-1 text-[11px] text-slate-500">{c.remarks.length} remark(s)</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!open} onClose={() => setOpenClaimId(null)} title={open ? `Warranty Claim ${open.claimNumber} — ${open.plateNumber}` : ''} size="max-w-4xl">
        {open && <ClaimDetails key={open.id} claim={open} parts={parts} suppliers={suppliers} onDeleted={() => setOpenClaimId(null)} />}
      </Modal>
    </div>
  );
}

function ClaimDetails({ claim, parts, suppliers, onDeleted }: { claim: WarrantyClaim; parts: Part[]; suppliers: Supplier[]; onDeleted: () => void }) {
  const can = useCan();
  const canEdit = can('jobs', 'edit');
  const { pending, run } = useAction();
  const initial: ClaimUpdateInput = {
    warrantyNo: claim.warrantyNo ?? '',
    fault: claim.fault ?? '',
    supplierId: claim.supplierId,
    sendDate: claim.sendDate,
    completeDate: claim.completeDate,
    returnDate: claim.returnDate,
    rejected: claim.status === 'Rejected',
  };
  const [f, setF] = useState<ClaimUpdateInput>(initial);
  const [remark, setRemark] = useState('');
  const [lines, setLines] = useState<ClaimPartInput[]>([{ partId: null, sku: '', partName: '', qty: 1 }]);
  const [ordering, setOrdering] = useState(false);
  const [receiving, setReceiving] = useState<WarrantyItem | null>(null);
  const changed = JSON.stringify(f) !== JSON.stringify(initial);
  const datesError = claimDatesError(f, isoDate());
  const nextStatus = claimStatusFor(f, f.rejected);
  const closed = claim.status === 'Returned' || claim.status === 'Rejected';
  const toOrder = filledLines(lines);

  return (
    <div className="space-y-5 p-6">
      {/* Header: Bike No, job, customer */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-violet-200 bg-violet-50/50 p-3 text-sm">
        <span className="text-slate-600">Bike No</span>
        <Plate>{claim.plateNumber}</Plate>
        <span className="text-xs text-slate-600">
          {claim.makeModel} •{' '}
          <Link href={`/customers/${claim.customerId}`} className="text-blue-600 hover:underline">
            {claim.customerName}
          </Link>{' '}
          ({claim.customerPhone}) • {claim.jobNumber} ({claim.jobStatus})
        </span>
        <span className="ml-auto" title={CLAIM_STATUS_HINT[claim.status]}>
          <Badge cls={CLAIM_STATUS_CLS[claim.status]}>{claim.status}</Badge>
        </span>
      </div>

      {/* Claim details + lifecycle dates */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => updateWarrantyClaim(claim.id, f));
        }}
        className="space-y-4"
      >
        <fieldset disabled={!canEdit || pending} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className={labelCls}>
                Warranty No. <InfoTip>The manufacturer / dealer warranty (claim) number.</InfoTip>
              </label>
              <input value={f.warrantyNo} onChange={(e) => setF({ ...f, warrantyNo: e.target.value })} maxLength={60} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Supplier</label>
              <select value={f.supplierId ?? ''} onChange={(e) => setF({ ...f, supplierId: Number(e.target.value) || null })} className={inputCls}>
                <option value="">— None —</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Fault / Complaint</label>
              <input value={f.fault} onChange={(e) => setF({ ...f, fault: e.target.value })} maxLength={255} className={inputCls} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            {CLAIM_DATES.map((d) => (
              <div key={d.key}>
                <label className={labelCls}>
                  {d.label} <InfoTip>{d.hint} Setting it moves the claim to “{d.status}”.</InfoTip>
                </label>
                <input
                  type="date"
                  max={isoDate()}
                  value={f[d.key] ?? ''}
                  onChange={(e) => setF({ ...f, [d.key]: e.target.value || null })}
                  className={inputCls}
                />
              </div>
            ))}
            <label className="flex items-end gap-2 pb-2 text-xs font-medium text-rose-700">
              <input type="checkbox" checked={f.rejected} onChange={(e) => setF({ ...f, rejected: e.target.checked })} className="h-4 w-4 rounded" />
              Claim rejected
            </label>
          </div>
        </fieldset>
        {datesError && <p className="text-xs font-semibold text-rose-700">{datesError}</p>}
        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            {changed && !datesError && (
              <span className="text-xs text-slate-500">
                Status after saving: <strong>{nextStatus}</strong>
              </span>
            )}
            <button type="submit" disabled={!changed || !!datesError || pending} className={btn('primary')}>
              {pending ? 'Saving…' : 'Save Claim'}
            </button>
          </div>
        )}
      </form>

      {/* Replacement parts */}
      <section>
        <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
          Replacement Parts ({claim.parts.length})
          <InfoTip>
            Ordered parts wait <strong>On Order</strong>. <strong>Receive</strong> routes one into Spare Parts → Replacement Stock (not Retail Stock — it
            can&apos;t be sold). Fit or return it from Replacement Stock.
          </InfoTip>
        </h4>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2">Ref</th>
                <th className="px-3 py-2">Part</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2">Ordered</th>
                <th className="px-3 py-2">Received</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {claim.parts.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-slate-400">
                    No replacement parts ordered yet.
                  </td>
                </tr>
              )}
              {claim.parts.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2 font-mono font-semibold">{p.refNumber}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-slate-800">{p.partName}</div>
                    <div className="font-mono text-[11px] text-slate-500">{p.sku}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{p.qty}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{p.orderedDate ?? '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{p.receivedDate ?? '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Badge cls={PART_CLS[p.status]}>{p.status === 'Ordered' ? 'On Order' : p.status}</Badge>
                    {p.closedDate && <div className="mt-0.5 text-[11px] text-slate-500">{p.closedDate}</div>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {p.status === 'Ordered' && (canEdit || can('inventory', 'add')) && (
                      <button type="button" onClick={() => setReceiving(p)} disabled={pending} className={btn('primary', 'sm')}>
                        <PackageOpen className="h-3.5 w-3.5" /> Receive
                      </button>
                    )}
                    {p.status !== 'Ordered' && can('inventory') && (
                      <Link href="/inventory/warranty" className="text-[11px] font-semibold text-blue-600 hover:underline">
                        Replacement Stock
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canEdit && !closed && (
          <div className="mt-2">
            {ordering ? (
              <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
                <ClaimPartLines parts={parts} lines={lines} onChange={setLines} />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setOrdering(false)} className={btn('secondary', 'sm')}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={pending || !toOrder.length || toOrder.some((l) => !l.sku.trim() || !l.partName.trim() || !(l.qty >= 1))}
                    onClick={() =>
                      run(
                        () => addClaimParts(claim.id, toOrder),
                        () => {
                          setOrdering(false);
                          setLines([{ partId: null, sku: '', partName: '', qty: 1 }]);
                        },
                      )
                    }
                    className={btn('primary', 'sm')}
                  >
                    Order {toOrder.length || ''} part{toOrder.length === 1 ? '' : 's'}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setOrdering(true)} className="text-xs font-semibold text-blue-700 hover:underline">
                + Order more replacement parts
              </button>
            )}
          </div>
        )}
      </section>

      {/* Remarks */}
      <section>
        <h4 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Remarks ({claim.remarks.length})</h4>
        <ul className="space-y-2">
          {claim.remarks.length === 0 && <li className="text-xs text-slate-400">No remarks yet.</li>}
          {claim.remarks.map((r) => (
            <li key={r.id} className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-sm">
              <p className="whitespace-pre-wrap text-slate-800">{r.remark}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {r.createdBy} • {formatDateTime(r.createdAt)}
              </p>
            </li>
          ))}
        </ul>
        {canEdit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => addClaimRemark(claim.id, remark),
                () => setRemark(''),
              );
            }}
            className="mt-2 flex gap-2"
          >
            <input
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              maxLength={500}
              placeholder="Add a remark on the claim resolution…"
              className={inputCls}
            />
            <button type="submit" disabled={pending || !remark.trim()} className={`${btn('secondary')} shrink-0`}>
              <MessageSquarePlus className="h-4 w-4" /> Add
            </button>
          </form>
        )}
      </section>

      <div className="flex items-center justify-between border-t border-slate-200 pt-4 text-[11px] text-slate-500">
        <span>
          Opened by {claim.createdBy} on {formatDateTime(claim.createdAt)}
        </span>
        {can('jobs', 'delete') && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              confirm(
                `Delete ${claim.claimNumber}? Its remarks are deleted and parts still on order are cancelled; received parts stay in Replacement Stock.${claim.jobStatus === 'Warranty' ? ` ${claim.jobNumber} goes back to In Progress.` : ''}`,
              ) && run(() => deleteWarrantyClaim(claim.id), onDeleted)
            }
            className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete claim
          </button>
        )}
      </div>

      <Modal open={!!receiving} onClose={() => setReceiving(null)} title={`Receive ${receiving?.refNumber ?? ''}`} size="max-w-md">
        {receiving && <ReceivePartForm key={receiving.id} item={receiving} onClose={() => setReceiving(null)} />}
      </Modal>
    </div>
  );
}
