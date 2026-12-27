'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, PackageCheck, PackageOpen, Pencil, Plus, Search, ShieldCheck, Trash2, Undo2, Wrench } from 'lucide-react';
import { addWarrantyItem, deleteWarrantyItem, setWarrantyItemStatus, updateWarrantyItem } from '@/actions/warranty-stock';
import { ReceivePartForm } from './ReceivePartForm';
import { Badge, EmptyRow, Modal, ModalFooter, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { useCan } from '@/components/Permissions';
import { InfoTip } from '@/components/InfoTip';
import { SearchSelect } from '@/components/SearchSelect';
import { PartPicker } from '@/components/PartPicker';
import { downloadCsv } from '@/lib/csv';
import { isoDate } from '@/lib/format';
import type { Part, Supplier } from '@/lib/types';
import {
  WARRANTY_STATUS_HINT,
  type WarrantyBikeOption,
  type WarrantyItem,
  type WarrantyItemInput,
  type WarrantyJobOption,
  type WarrantyStatus,
} from '@/lib/warranty-stock';

const STATUS_CLS: Record<WarrantyStatus, string> = {
  Ordered: 'bg-amber-50 text-amber-700 border-amber-200',
  'In Stock': 'bg-violet-50 text-violet-700 border-violet-200',
  Fitted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Returned: 'bg-slate-100 text-slate-600 border-slate-200',
};
type Filter = WarrantyStatus | 'all';
const PAGE = 100;

/** Spare Parts → Replacement Stock: warranty replacement parts (ordered by claims, then received), each tied to its bike, never sold. */
export function WarrantyStockView({
  items,
  bikes,
  jobs,
  parts,
  suppliers,
}: {
  items: WarrantyItem[];
  bikes: WarrantyBikeOption[];
  jobs: WarrantyJobOption[];
  parts: Part[];
  suppliers: Supplier[];
}) {
  const can = useCan();
  const { pending, run } = useAction();
  const [filter, setFilter] = useState<Filter>('In Stock');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<WarrantyItem | 'new' | null>(null);
  const [fitting, setFitting] = useState<WarrantyItem | null>(null);
  const [receiving, setReceiving] = useState<WarrantyItem | null>(null);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: items.length, Ordered: 0, 'In Stock': 0, Fitted: 0, Returned: 0 };
    for (const i of items) c[i.status]++;
    return c;
  }, [items]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    return items.filter(
      (i) =>
        (filter === 'all' || i.status === filter) &&
        (!s ||
          [i.refNumber, i.sku, i.partName, i.plateNumber, i.customerName, i.claimNo ?? '', i.claimNumber ?? '', i.jobNumber ?? '', i.supplierName ?? '']
            .join(' ')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .includes(s)),
    );
  }, [items, filter, q]);
  const qtyInStock = items.filter((i) => i.status === 'In Stock').reduce((s, i) => s + i.qty, 0);

  const exportCsv = () =>
    downloadCsv(`warranty-stock-${filter === 'all' ? 'all' : filter.toLowerCase().replace(' ', '-')}-${isoDate()}.csv`, [
      ['Ref', 'Ordered', 'Received', 'Part No', 'Part', 'Qty', 'Bike', 'Model', 'Customer', 'Warranty Claim', 'Warranty No', 'Job Card', 'Fault', 'Supplier', 'Status', 'Fitted / Returned', 'Note'],
      ...shown.map((i) => [
        i.refNumber,
        i.orderedDate ?? '',
        i.receivedDate ?? '',
        i.sku,
        i.partName,
        i.qty,
        i.plateNumber,
        i.makeModel,
        i.customerName,
        i.claimNumber ?? '',
        i.claimNo ?? '',
        i.jobNumber ?? '',
        i.fault ?? '',
        i.supplierName ?? '',
        i.status,
        i.closedDate ?? '',
        i.note ?? '',
      ]),
    ]);

  const filters: { key: Filter; label: string }[] = [
    { key: 'Ordered', label: 'On Order' },
    { key: 'In Stock', label: 'In Stock' },
    { key: 'Fitted', label: 'Fitted' },
    { key: 'Returned', label: 'Returned' },
    { key: 'all', label: 'All' },
  ];

  return (
    <div className="space-y-4">
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-violet-600" /> Replacement Stock
              <InfoTip width="max-w-sm">
                Warranty replacement parts. A job card moved to <strong>Warranty</strong> orders them (<strong>On Order</strong>); <strong>Receive</strong>{' '}
                routes them here (<strong>In Stock</strong>). They stay out of Retail Stock — never sold, billed or listed with retail parts — and each one
                belongs to the bike of its claim. Mark it <strong>Fitted</strong> when it goes on that bike (free of charge), or <strong>Returned</strong> when
                it goes back to the supplier.
              </InfoTip>
            </h2>
            <p className="text-xs text-slate-500">
              {counts['In Stock']} item{counts['In Stock'] === 1 ? '' : 's'} ({qtyInStock} pcs) waiting to be fitted
              {counts.Ordered > 0 && ` • ${counts.Ordered} on order`}
            </p>
          </div>
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimit(PAGE);
              }}
              placeholder="Part, plate, customer, claim no…"
              className={`${inputCls} w-64 py-1.5 pl-8 text-xs`}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={exportCsv} disabled={!shown.length} className={btn('secondary')}>
            <Download className="h-4 w-4" /> Excel
          </button>
          {can('inventory', 'add') && (
            <button type="button" onClick={() => setEditing('new')} disabled={!bikes.length} className={btn('primary')}>
              <Plus className="h-4 w-4" /> Receive Warranty Part
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.key}
            onClick={() => {
              setFilter(f.key);
              setLimit(PAGE);
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${filter === f.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}
          >
            {f.label} ({counts[f.key]})
          </button>
        ))}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Ref / Received</th>
                <th className="px-4 py-3">Part</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3">
                  Bike <InfoTip>The bike whose warranty claim this part is for — it can only be fitted to this bike.</InfoTip>
                </th>
                <th className="px-4 py-3">Claim / Job</th>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.length === 0 && (
                <EmptyRow colSpan={8}>
                  {items.length === 0
                    ? 'No replacement parts yet — they appear here when a job card is moved to Warranty, or use “Receive Warranty Part”.'
                    : 'Nothing matches this filter.'}
                </EmptyRow>
              )}
              {shown.slice(0, limit).map((i) => (
                <tr key={i.id} className="align-top hover:bg-slate-50/70">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-mono text-xs font-semibold text-slate-900">{i.refNumber}</div>
                    <div className="text-[11px] text-slate-500">{i.receivedDate ? `Received ${i.receivedDate}` : `Ordered ${i.orderedDate ?? '—'}`}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{i.partName}</div>
                    <div className="font-mono text-[11px] text-slate-500">{i.sku}</div>
                    {i.fault && <div className="mt-0.5 max-w-xs text-[11px] text-slate-500">Fault: {i.fault}</div>}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">{i.qty}</td>
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-slate-900">{i.plateNumber}</div>
                    <div className="text-[11px] text-slate-500">{i.makeModel}</div>
                    <Link href={`/customers/${i.customerId}`} className="text-[11px] text-blue-600 hover:underline">
                      {i.customerName}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {i.claimNumber && (
                      <Link href={`/job-cards/warranty?claim=${i.claimId}`} className="font-semibold text-blue-600 hover:underline">
                        {i.claimNumber}
                      </Link>
                    )}
                    {i.claimNo ? <div className="font-medium text-slate-800">Warranty {i.claimNo}</div> : !i.claimNumber && <div className="text-slate-400">No claim</div>}
                    {i.jobNumber && <div className="text-slate-500">{i.jobNumber}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{i.supplierName ?? '—'}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span title={WARRANTY_STATUS_HINT[i.status]}>
                      <Badge cls={STATUS_CLS[i.status]}>{i.status}</Badge>
                    </span>
                    {i.closedDate && <div className="mt-1 text-[11px] text-slate-500">{i.closedDate}</div>}
                    {i.invoiceNumber && <div className="text-[11px] font-semibold text-emerald-700" title="Fitted free of charge on this invoice">on {i.invoiceNumber}</div>}
                    {i.note && <div className="mt-0.5 max-w-[10rem] text-[11px] text-slate-500">{i.note}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      {i.status === 'Ordered' && (can('inventory', 'add') || can('jobs', 'edit')) && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => setReceiving(i)}
                          className={btn('primary', 'sm')}
                          title="The part has arrived — route it into Replacement Stock"
                        >
                          <PackageOpen className="h-3.5 w-3.5" /> Receive
                        </button>
                      )}
                      {can('inventory', 'edit') && i.status === 'In Stock' && (
                        <>
                          <button type="button" onClick={() => setFitting(i)} disabled={pending} className={btn('success', 'sm')} title={`Fit to ${i.plateNumber}`}>
                            <Wrench className="h-3.5 w-3.5" /> Fit
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() =>
                              confirm(`Mark ${i.refNumber} (${i.partName}) as returned to the supplier today?`) &&
                              run(() => setWarrantyItemStatus(i.id, 'Returned', isoDate()))
                            }
                            className={btn('secondary', 'sm')}
                            title="Returned to the supplier / manufacturer"
                          >
                            <PackageCheck className="h-3.5 w-3.5" /> Return
                          </button>
                        </>
                      )}
                      {can('inventory', 'edit') && !i.invoiceNumber && (i.status === 'Fitted' || i.status === 'Returned') && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => confirm(`Put ${i.refNumber} back In Stock?`) && run(() => setWarrantyItemStatus(i.id, 'In Stock', ''))}
                          className={btn('secondary', 'sm')}
                          title="Undo: back In Stock"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {can('inventory', 'edit') && (
                        <button type="button" onClick={() => setEditing(i)} disabled={pending} className={btn('secondary', 'sm')} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {can('inventory', 'delete') && !i.invoiceNumber && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() =>
                            confirm(i.status === 'Ordered' ? `Cancel the order ${i.refNumber} (${i.partName})?` : `Delete ${i.refNumber} (${i.partName} for ${i.plateNumber})?`) &&
                            run(() => deleteWarrantyItem(i.id))
                          }
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                          title={i.status === 'Ordered' ? 'Cancel order' : 'Delete'}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown.length > limit && (
          <div className="border-t border-slate-100 p-3 text-center">
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="text-xs font-semibold text-blue-700 hover:underline">
              Show more ({shown.length - limit} left)
            </button>
          </div>
        )}
      </div>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Receive Warranty Part' : `Edit ${editing?.refNumber ?? ''}`}>
        {editing !== null && (
          <WarrantyItemForm
            key={editing === 'new' ? 'new' : editing.id}
            item={editing === 'new' ? null : editing}
            bikes={bikes}
            jobs={jobs}
            parts={parts}
            suppliers={suppliers}
            onClose={() => setEditing(null)}
          />
        )}
      </Modal>
      <Modal open={receiving !== null} onClose={() => setReceiving(null)} title={`Receive ${receiving?.refNumber ?? ''}`} size="max-w-md">
        {receiving && <ReceivePartForm key={receiving.id} item={receiving} onClose={() => setReceiving(null)} />}
      </Modal>
      <Modal open={fitting !== null} onClose={() => setFitting(null)} title={`Fit ${fitting?.refNumber ?? ''} to ${fitting?.plateNumber ?? ''}`} size="max-w-md">
        {fitting && <FitForm key={fitting.id} item={fitting} jobs={jobs.filter((j) => j.bikeId === fitting.bikeId)} onClose={() => setFitting(null)} />}
      </Modal>
    </div>
  );
}

function WarrantyItemForm({
  item,
  bikes,
  jobs,
  parts,
  suppliers,
  onClose,
}: {
  item: WarrantyItem | null;
  bikes: WarrantyBikeOption[];
  jobs: WarrantyJobOption[];
  parts: Part[];
  suppliers: Supplier[];
  onClose: () => void;
}) {
  const { pending, run } = useAction();
  const [f, setF] = useState<WarrantyItemInput>({
    bikeId: item?.bikeId ?? 0,
    jobCardId: item?.jobCardId ?? null,
    partId: item?.partId ?? null,
    sku: item?.sku ?? '',
    partName: item?.partName ?? '',
    qty: item?.qty ?? 1,
    claimNo: item?.claimNo ?? '',
    fault: item?.fault ?? '',
    supplierId: item?.supplierId ?? null,
    receivedDate: item ? (item.receivedDate ?? '') : isoDate(),
    note: item?.note ?? '',
  });
  const set = <K extends keyof WarrantyItemInput>(k: K, v: WarrantyItemInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const bikeJobs = jobs.filter((j) => j.bikeId === f.bikeId);
  const bikeOptions = useMemo(() => bikes.map((b) => ({ value: b.id, label: b.plateNumber, hint: `${b.makeModel} • ${b.customerName}` })), [bikes]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => (item ? updateWarrantyItem(item.id, f) : addWarrantyItem(f)), onClose);
      }}
      className="space-y-4 p-6"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>
            Bike (warranty claim) * <InfoTip>The part is kept for this bike only and can be fitted only to it.</InfoTip>
          </label>
          <SearchSelect
            options={bikeOptions}
            value={f.bikeId}
            onChange={(v) => setF((x) => ({ ...x, bikeId: v, jobCardId: null }))}
            placeholder="Search plate, model or customer…"
          />
        </div>
        <div>
          <label className={labelCls}>Job Card (optional)</label>
          <select
            value={f.jobCardId ?? ''}
            onChange={(e) => set('jobCardId', Number(e.target.value) || null)}
            disabled={!f.bikeId || !bikeJobs.length}
            className={inputCls}
          >
            <option value="">{!f.bikeId ? '— Pick the bike first —' : bikeJobs.length ? '— None —' : 'No job cards for this bike'}</option>
            {bikeJobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.jobNumber} ({j.createdAt.slice(0, 10)})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className={labelCls}>
          Catalog part (optional) <InfoTip>Fills the Part No. and name. Retail stock of that part is not changed.</InfoTip>
        </label>
        <PartPicker
          parts={parts}
          value={f.partId}
          onChange={(p) => setF((x) => ({ ...x, partId: p?.id ?? null, sku: p ? p.sku : x.sku, partName: p ? p.name : x.partName }))}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_2fr_90px]">
        <div>
          <label className={labelCls}>Part No. / SKU *</label>
          <input required value={f.sku} onChange={(e) => set('sku', e.target.value.toUpperCase())} maxLength={40} className={`${inputCls} font-mono`} />
        </div>
        <div>
          <label className={labelCls}>Part Name *</label>
          <input required value={f.partName} onChange={(e) => set('partName', e.target.value)} maxLength={150} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Qty *</label>
          <input required type="number" min={1} step={1} value={f.qty} onChange={(e) => set('qty', Number(e.target.value))} className={inputCls} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className={labelCls}>
            Claim No. <InfoTip>The manufacturer / dealer warranty claim number.</InfoTip>
          </label>
          <input value={f.claimNo} onChange={(e) => set('claimNo', e.target.value)} maxLength={60} placeholder="e.g. TVS-WC-12345" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Supplier</label>
          <select value={f.supplierId ?? ''} onChange={(e) => set('supplierId', Number(e.target.value) || null)} className={inputCls}>
            <option value="">— None —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Received Date {item?.status === 'Ordered' ? '' : '*'}</label>
          {item?.status === 'Ordered' ? (
            <p className="py-2 text-xs text-amber-700">On order — use Receive</p>
          ) : (
            <input required type="date" max={isoDate()} value={f.receivedDate} onChange={(e) => set('receivedDate', e.target.value)} className={inputCls} />
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Fault / Complaint</label>
          <input value={f.fault} onChange={(e) => set('fault', e.target.value)} maxLength={255} placeholder="e.g. Clutch plate slipping" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Note</label>
          <input value={f.note} onChange={(e) => set('note', e.target.value)} maxLength={255} placeholder="Optional" className={inputCls} />
        </div>
      </div>
      <ModalFooter
        onCancel={onClose}
        submitLabel={item ? 'Save Changes' : 'Receive into Warranty Stock'}
        pending={pending}
        disabled={!f.bikeId || !f.sku.trim() || !f.partName.trim() || !(f.qty >= 1)}
      />
    </form>
  );
}

function FitForm({ item, jobs, onClose }: { item: WarrantyItem; jobs: WarrantyJobOption[]; onClose: () => void }) {
  const { pending, run } = useAction();
  const [date, setDate] = useState(isoDate());
  const [jobId, setJobId] = useState<number | null>(item.jobCardId);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setWarrantyItemStatus(item.id, 'Fitted', date, jobId), onClose);
      }}
      className="space-y-4 p-6"
    >
      <p className="text-sm text-slate-700">
        {item.qty} × <strong>{item.partName}</strong> ({item.sku}) is fitted to <strong>{item.plateNumber}</strong>. It is free of charge: nothing is billed and
        Retail Stock does not change.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={labelCls}>Fitted Date *</label>
          <input required type="date" max={isoDate()} min={item.receivedDate ?? undefined} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>On Job Card</label>
          <select value={jobId ?? ''} onChange={(e) => setJobId(Number(e.target.value) || null)} className={inputCls}>
            <option value="">{jobs.length ? '— None —' : 'No job cards'}</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.jobNumber} ({j.createdAt.slice(0, 10)})
              </option>
            ))}
          </select>
        </div>
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Mark as Fitted" variant="success" pending={pending} />
    </form>
  );
}
