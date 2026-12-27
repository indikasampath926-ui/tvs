'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Pencil, Plus, Printer, Receipt, Search, Trash2 } from 'lucide-react';
import { addLaborToJob, addPartToJob, assignMechanic, deleteJobCard, removeJobItem, updateJobCard, updateJobStatus } from '@/actions/jobs';
import { getJobInvoicePartLines, saveJobPartEmployees } from '@/actions/parts-incentive';
import { getCompletedJobReminder, saveCompletedJobReminder, type CompletedJobReminder } from '@/actions/completed-job';
import { ServiceTypeSelect } from '@/components/ServiceTypeSelect';
import { InvoiceModal } from '@/components/InvoiceModal';
import { InvoicePrintModal } from '@/components/InvoicePrint';
import { NewJobModal } from '@/components/NewJobModal';
import { PartPicker } from '@/components/PartPicker';
import { useLaborStaff } from '@/components/useLaborStaff';
import { Badge, EmptyRow, Modal, ModalFooter, Plate, btn, cardCls, formToObject, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { calcItemsSubtotal, formatDateTime, formatLKR, lineTotal } from '@/lib/format';
import { JOB_STATUSES, type Bike, type Customer, type Invoice, type JobCard, type JobStatus, type Part, type ServiceCategory, type Staff, type Supplier } from '@/lib/types';
import { OpenWarrantyClaimForm } from './OpenWarrantyClaim';
import type { WarrantyItem } from '@/lib/warranty-stock';
import { useCan, useSessionUser } from '@/components/Permissions';

type Props = {
  jobs: JobCard[];
  customers: Customer[];
  bikes: Bike[];
  staff: Staff[];
  parts: Part[];
  invoices: Invoice[];
  serviceCategories: ServiceCategory[];
  /** Pending service reminder notes per bike (shown when opening a job card). */
  reminderNotes: Record<number, { date: string; note: string }[]>;
  /** Unpaid credit per customer, warned about when opening a job card. */
  creditByCustomer: Record<number, { amount: number; bills: number }>;
  newJob: { customerId?: number; bikeId?: number } | null;
  /** Each job card's warranty claim (if it has one). */
  claims: Record<number, { id: number; claimNumber: string; status: string }>;
  suppliers: Supplier[];
  /** Replacement Stock parts In Stock (searched with retail stock when invoicing). */
  warrantyStock: WarrantyItem[];
};

const STATUS_SELECT_CLS: Record<JobStatus, string> = {
  Pending: 'bg-slate-50 text-slate-700 border-slate-200',
  'In Progress': 'bg-blue-50 text-blue-700 border-blue-200',
  'Waiting for Parts': 'bg-amber-50 text-amber-700 border-amber-200',
  Warranty: 'bg-violet-50 text-violet-700 border-violet-200',
  'Ready for Pickup': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Completed: 'bg-slate-100 text-slate-500 border-slate-200',
};

export function JobCardsView({ jobs, customers, bikes, staff, parts, invoices, serviceCategories, creditByCustomer, reminderNotes, newJob, claims, suppliers, warrantyStock }: Props) {
  const router = useRouter();
  const [filter, setFilter] = useState<'All' | JobStatus>('Pending');
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(!!newJob);
  const [detailsId, setDetailsId] = useState<number | null>(null);
  const [itemsId, setItemsId] = useState<number | null>(null);
  const [invoiceFor, setInvoiceFor] = useState<JobCard | null>(null);
  const [printJobId, setPrintJobId] = useState<number | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  // Invoiced + Completed job: only the Employee No. on its part lines can be changed.
  const [empJobId, setEmpJobId] = useState<number | null>(null);
  // Job card being moved to "Warranty" (opens its warranty claim).
  const [claimJobId, setClaimJobId] = useState<number | null>(null);
  const { pending, run } = useAction();
  const can = useCan();
  const isAdmin = useSessionUser()?.role === 'Admin';
  // Found by job id, so the preview opens as soon as a freshly issued invoice arrives.
  const printInvoice = printJobId ? (invoices.find((i) => i.jobCardId === printJobId) ?? null) : null;

  // Opened from the header button or a customer's "create job" icon (?new=1).
  const newJobKey = newJob ? `${newJob.customerId ?? ''}-${newJob.bikeId ?? ''}` : null;
  useEffect(() => {
    if (newJobKey) setNewOpen(true);
  }, [newJobKey]);

  const closeNew = () => {
    setNewOpen(false);
    if (newJob) router.replace('/job-cards', { scroll: false });
  };

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return jobs.filter(
      (j) =>
        (filter === 'All' || j.status === filter) &&
        (!s || [j.jobNumber, j.plateNumber, j.customerName, j.customerPhone, j.makeModel].some((v) => v.toLowerCase().includes(s))),
    );
  }, [jobs, filter, q]);
  const count = (s: 'All' | JobStatus) => (s === 'All' ? jobs.length : jobs.filter((j) => j.status === s).length);

  // Look modals up by id so they always show fresh data after an action.
  const detailsJob = jobs.find((j) => j.id === detailsId) ?? null;
  const itemsJob = jobs.find((j) => j.id === itemsId) ?? null;
  const editJob = jobs.find((j) => j.id === editId) ?? null;
  const empJob = jobs.find((j) => j.id === empJobId) ?? null;
  const claimJob = jobs.find((j) => j.id === claimJobId) ?? null;

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 xl:flex-row xl:items-center`}>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 xl:pb-0">
          {([...JOB_STATUSES, 'All'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                filter === st ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st} <span className="opacity-60">({count(st)})</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Job #, plate, customer…" className={`${inputCls} w-52 py-1.5 pl-8 text-xs`} />
          </div>
          {can('jobs', 'add') && (
            <button onClick={() => setNewOpen(true)} className={`${btn('primary')} shrink-0`}>
              <Plus className="h-4 w-4" /> Create Job Card
            </button>
          )}
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Job #</th>
                <th className="px-4 py-3">Bike & Customer</th>
                <th className="px-4 py-3">Mechanic</th>
                <th className="px-4 py-3">Opened</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Invoice</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 && <EmptyRow colSpan={7}>No job cards match the selected filter.</EmptyRow>}
              {filtered.map((job) => {
                const invoiced = !!job.invoiceNumber;
                // Invoiced + Completed = locked; moving the status back reopens it for more items.
                const locked = invoiced && job.status === 'Completed';
                // Row click opens the invoice: print preview if billed, otherwise the generate-invoice form.
                const openInvoice = () => {
                  if (locked) setPrintJobId(job.id);
                  else setInvoiceFor(job);
                };
                const stop = (e: React.SyntheticEvent) => e.stopPropagation();
                return (
                  <tr
                    key={job.id}
                    onClick={openInvoice}
                    title={locked ? `Open invoice ${job.invoiceNumber}` : invoiced ? `Update invoice ${job.invoiceNumber}` : 'Generate invoice'}
                    className="cursor-pointer hover:bg-blue-50/50"
                  >
                    <td className="px-4 py-3 whitespace-nowrap" onClick={stop}>
                      <button
                        onClick={() => setDetailsId(job.id)}
                        title="Job details, parts & labor"
                        className="font-semibold text-blue-700 underline-offset-2 hover:underline"
                      >
                        {job.jobNumber}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Plate>{job.plateNumber}</Plate>
                        <span className="text-xs text-slate-500">{job.makeModel}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-600">{job.customerName}</div>
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-700">{job.mechanicName ?? 'Unassigned'}</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">{formatDateTime(job.createdAt)}</td>
                    <td className="px-4 py-3" onClick={stop}>
                      <select
                        value={job.status}
                        disabled={pending || !can('jobs', 'edit') || (job.status === 'Completed' && !isAdmin)}
                        title={job.status === 'Completed' && !isAdmin ? 'Only an Admin can change a Completed job' : undefined}
                        onChange={(e) => {
                          const s = e.target.value as JobStatus;
                          const claim = claims[job.id];
                          // "Warranty" opens the warranty claim form (unless the job already has an open claim).
                          if (s === 'Warranty' && (!claim || claim.status === 'Returned' || claim.status === 'Rejected')) setClaimJobId(job.id);
                          else run(() => updateJobStatus(job.id, s));
                        }}
                        className={`rounded-lg border px-2 py-1 text-xs font-semibold focus:outline-none disabled:opacity-80 ${STATUS_SELECT_CLS[job.status]}`}
                      >
                        {JOB_STATUSES.map((s) => (
                          <option key={s} value={s} disabled={s === 'Completed' && !isAdmin && job.status !== 'Completed'}>
                            {s}
                            {s === 'Completed' && !isAdmin && job.status !== 'Completed' ? ' (Admin only)' : ''}
                          </option>
                        ))}
                      </select>
                      {claims[job.id] && (
                        <Link
                          href={`/job-cards/warranty?claim=${claims[job.id].id}`}
                          className="mt-1 block text-[11px] font-semibold whitespace-nowrap text-violet-700 hover:underline"
                          title={`Warranty claim — ${claims[job.id].status}`}
                        >
                          🛡 {claims[job.id].claimNumber} · {claims[job.id].status}
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {invoiced ? (
                        <Badge cls="border-emerald-200 bg-emerald-50 text-emerald-700">
                          <Printer className="mr-1 h-3 w-3" /> {job.invoiceNumber}
                        </Badge>
                      ) : (
                        <Badge cls="border-slate-200 bg-slate-50 text-slate-500">
                          <Receipt className="mr-1 h-3 w-3" /> Not invoiced
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap" onClick={stop}>
                      {can('jobs', 'edit') && (
                        <button
                          type="button"
                          title={locked ? 'Invoiced & Completed — edit the next service reminder and Employee Nos.' : 'Edit job card'}
                          onClick={() => (locked ? setEmpJobId(job.id) : setEditId(job.id))}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      )}
                      {can('jobs', 'delete') && (
                        <button
                          type="button"
                          title={invoiced ? 'Invoiced — can no longer be deleted' : 'Delete job card'}
                          disabled={invoiced || pending}
                          onClick={() =>
                            confirm(`Delete job card ${job.jobNumber} (${job.plateNumber})?

Its spare parts and labor lines are deleted too. This cannot be undone.`) && run(() => deleteJobCard(job.id))
                          }
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!detailsJob} onClose={() => setDetailsId(null)} title={`Job Card ${detailsJob?.jobNumber ?? ''}`}>
        {detailsJob && (
          <JobDetails
            job={detailsJob}
            staff={staff}
            parts={parts}
            onAddItems={() => setItemsId(detailsJob.id)}
            onInvoice={() => {
              setDetailsId(null);
              setInvoiceFor(detailsJob);
            }}
            onPrint={() => {
              setDetailsId(null);
              setPrintJobId(detailsJob.id);
            }}
          />
        )}
      </Modal>
      <Modal open={!!claimJob} onClose={() => setClaimJobId(null)} title={`Move ${claimJob?.jobNumber ?? ''} to Warranty — open a warranty claim`} size="max-w-3xl">
        {claimJob && <OpenWarrantyClaimForm key={claimJob.id} job={claimJob} parts={parts} suppliers={suppliers} onClose={() => setClaimJobId(null)} />}
      </Modal>
      <Modal open={!!editJob} onClose={() => setEditId(null)} title={`Edit Job Card ${editJob?.jobNumber ?? ''}`} size="max-w-lg">
        {editJob && <EditJobForm job={editJob} serviceCategories={serviceCategories} onClose={() => setEditId(null)} />}
      </Modal>
      <Modal
        open={!!empJob}
        onClose={() => setEmpJobId(null)}
        title={`Edit ${empJob?.invoiceNumber ?? ''} (${empJob?.jobNumber ?? ''}) — reminder & Employee Nos.`}
        size="max-w-2xl"
      >
        {empJob && <CompletedJobForm key={empJob.id} job={empJob} serviceCategories={serviceCategories.map((c) => c.name)} onClose={() => setEmpJobId(null)} />}
      </Modal>
      <Modal open={!!itemsJob} onClose={() => setItemsId(null)} title={`Add Spare Part or Labor to ${itemsJob?.jobNumber ?? ''}`}>
        {itemsJob && <AddItemsForm job={itemsJob} parts={parts} onDone={() => setItemsId(null)} />}
      </Modal>
      <NewJobModal
        key={newJobKey ?? 'manual'}
        open={newOpen}
        onClose={closeNew}
        onCreated={() => {
          setFilter('Pending');
          setQ('');
        }}
        customers={customers}
        bikes={bikes}
        staff={staff}
        serviceCategories={serviceCategories}
        creditByCustomer={creditByCustomer}
        reminderNotes={reminderNotes}
        initialCustomerId={newJob?.customerId}
        initialBikeId={newJob?.bikeId}
      />
      <InvoiceModal
        open={!!invoiceFor}
        onClose={() => setInvoiceFor(null)}
        onCreated={() => invoiceFor && setPrintJobId(invoiceFor.id)}
        job={invoiceFor}
        existing={invoiceFor ? (invoices.find((i) => i.jobCardId === invoiceFor.id) ?? null) : null}
        customers={customers}
        bikes={bikes}
        parts={parts}
        serviceCategories={serviceCategories.map((c) => c.name)}
        warrantyStock={warrantyStock}
        warrantyActive={
          !!invoiceFor &&
          (invoiceFor.status === 'Warranty' || (!!claims[invoiceFor.id] && !['Returned', 'Rejected'].includes(claims[invoiceFor.id].status)))
        }
      />
      <InvoicePrintModal invoice={printInvoice} onClose={() => setPrintJobId(null)} />
    </>
  );
}

function JobDetails({
  job,
  staff,
  parts,
  onAddItems,
  onInvoice,
  onPrint,
}: {
  job: JobCard;
  staff: Staff[];
  /** For each part's warranty. */
  parts: Part[];
  onAddItems: () => void;
  onInvoice: () => void;
  onPrint: () => void;
}) {
  const { pending, run } = useAction();
  const can = useCan();
  const invoiced = !!job.invoiceNumber;
  // Invoiced + Completed = locked; moving the status back (e.g. to In Progress) reopens it and changes update the same invoice.
  // Also read-only for users without the Edit privilege on job cards.
  const locked = (invoiced && job.status === 'Completed') || !can('jobs', 'edit');

  return (
    <div className="space-y-4 p-6">
      <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
        <div>
          <span className="text-[10px] font-semibold text-slate-400 uppercase">Customer</span>
          <p className="mt-0.5 text-sm font-bold text-slate-900">{job.customerName}</p>
          <p className="text-slate-600">{job.customerPhone}</p>
        </div>
        <div className="text-right">
          <span className="text-[10px] font-semibold text-slate-400 uppercase">Motorcycle</span>
          <p className="mt-0.5">
            <Plate>{job.plateNumber}</Plate>
          </p>
          <p className="mt-1 text-slate-600">
            {job.makeModel} • {job.odometerIn.toLocaleString()} km
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <label className="flex items-center gap-1.5">
          Mechanic:
          <select
            value={job.mechanicId ?? ''}
            disabled={pending || locked}
            onChange={(e) => run(() => assignMechanic(job.id, Number(e.target.value)))}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-800 focus:outline-none"
          >
            {!job.mechanicId && <option value="">Unassigned</option>}
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <span>Opened: {formatDateTime(job.createdAt)}</span>
        <span>
          Status: <strong className="text-slate-800">{job.status}</strong>
        </span>
        {job.quoteNumber && <Badge cls="border-blue-200 bg-blue-50 text-blue-700">from {job.quoteNumber}</Badge>}
      </div>

      <div className="space-y-1 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">
        {job.serviceTypes && (
          <p>
            <span className="font-semibold text-slate-900">Service Type:</span> {job.serviceTypes}
          </p>
        )}
        {(job.reportedIssues || !job.serviceTypes) && (
          <p>
            <span className="font-semibold text-slate-900">Notes:</span> {job.reportedIssues || '—'}
          </p>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
          <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Parts & Labor ({job.items.length})</span>
          {!locked && (
            <button onClick={onAddItems} className="text-xs font-medium text-blue-600 hover:underline">
              + Add Part / Labor
            </button>
          )}
        </div>
        <table className="w-full text-left text-xs">
          <tbody className="divide-y divide-slate-100">
            {job.items.length === 0 && (
              <tr>
                <td className="py-6 text-center text-slate-400">No parts or labor added yet.</td>
              </tr>
            )}
            {job.items.map((item) => (
              <tr key={item.id}>
                <td className="px-3 py-2 text-slate-700">
                  <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${item.type === 'part' ? 'bg-blue-500' : 'bg-emerald-500'}`} />
                  {item.name}
                </td>
                <td className="px-3 py-2 text-center text-slate-500">×{item.qty}</td>
                <td className="px-3 py-2 text-right font-medium whitespace-nowrap text-slate-900">
                  {formatLKR(lineTotal(item))}
                  {!!item.discount && <div className="text-[10px] font-normal text-rose-600">- {formatLKR(item.discount)} discount</div>}
                </td>
                <td className="w-8 px-2 py-2 text-right">
                  {!locked && (
                    <button
                      title="Remove item"
                      disabled={pending}
                      onClick={() => run(() => removeJobItem(item.id!))}
                      className="text-slate-300 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          {job.items.length > 0 && (
            <tfoot className="border-t border-slate-200 bg-slate-50">
              <tr>
                <td colSpan={2} className="px-3 py-2 text-right font-semibold text-slate-600">
                  Estimated Total
                </td>
                <td className="px-3 py-2 text-right font-bold whitespace-nowrap text-slate-900">{formatLKR(calcItemsSubtotal(job.items))}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {invoiced && (
        <p
          className={`rounded-lg border px-3 py-2 text-xs ${locked ? 'border-slate-200 bg-slate-50 text-slate-500' : 'border-amber-200 bg-amber-50 text-amber-800'}`}
        >
          {locked
            ? `Invoiced and Completed. To add more parts or labor, change the status (e.g. to In Progress) — ${job.invoiceNumber} is updated automatically.`
            : `Reopened — add or remove parts and labor, then click Update Invoice to re-issue ${job.invoiceNumber} (same number) and take any extra payment.`}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
        {invoiced ? (
          <>
            <Badge cls="border-emerald-200 bg-emerald-50 text-emerald-700">Invoiced • {job.invoiceNumber}</Badge>
            <button onClick={onPrint} className={btn(locked ? 'dark' : 'secondary')}>
              <Printer className="h-4 w-4" /> Print Invoice
            </button>
            {!locked && can('billing', 'edit') && (
              <button onClick={onInvoice} className={btn('success')}>
                <Receipt className="h-4 w-4" /> Update Invoice
              </button>
            )}
          </>
        ) : (
          can('billing', 'add') && (
            <button onClick={onInvoice} className={btn('success')}>
              <Receipt className="h-4 w-4" /> Generate Invoice
            </button>
          )
        )}
      </div>
    </div>
  );
}

function AddItemsForm({ job, parts, onDone }: { job: JobCard; parts: Part[]; onDone: () => void }) {
  const { pending, run } = useAction();
  const [partId, setPartId] = useState<number | null>(null);
  const laborStaff = useLaborStaff();
  return (
    <div className="space-y-5 p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = formToObject(e.currentTarget);
          run(() => addPartToJob(job.id, Number(f.partId), f.qty), onDone);
        }}
        className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
      >
        <h4 className="text-xs font-semibold tracking-wider text-blue-600 uppercase">Option A: Spare Part from Inventory</h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>Search Part (name or item no.)</label>
            <PartPicker parts={parts} value={partId} onChange={(p) => setPartId(p?.id ?? null)} name="partId" autoFocus />
          </div>
          <div>
            <label className={labelCls}>Quantity</label>
            <input type="number" name="qty" defaultValue={1} min={1} className={`${inputCls} py-1.5 text-xs`} />
          </div>
        </div>
        <button type="submit" disabled={pending || !partId} className={btn('primary', 'sm')}>
          Add Spare Part
        </button>
      </form>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = formToObject(e.currentTarget);
          run(() => addLaborToJob(job.id, Number(f.staffId), f.laborPrice), onDone);
        }}
        className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
      >
        <h4 className="text-xs font-semibold tracking-wider text-emerald-700 uppercase">Option B: Mechanic Labor / Service Charge</h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className={labelCls}>Mechanic *</label>
            {/* Staff & Payroll — the charge is added to this person's payroll once the job is invoiced. */}
            <select required name="staffId" defaultValue="" className={inputCls}>
              <option value="" disabled>
                Select mechanic
              </option>
              {laborStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.role})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Charge (LKR)</label>
            <input required type="number" min={0} name="laborPrice" placeholder="2500" className={inputCls} />
          </div>
        </div>
        <button type="submit" disabled={pending} className={btn('success', 'sm')}>
          Add Labor Charge
        </button>
      </form>
    </div>
  );
}

function EditJobForm({ job, serviceCategories, onClose }: { job: JobCard; serviceCategories: ServiceCategory[]; onClose: () => void }) {
  const [odometer, setOdometer] = useState(job.odometerIn);
  const [types, setTypes] = useState<string[]>(() =>
    (job.serviceTypes ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  );
  const [notes, setNotes] = useState(job.reportedIssues ?? '');
  const toggle = (name: string) => setTypes((t) => (t.includes(name) ? t.filter((x) => x !== name) : [...t, name]));
  const { pending, run } = useAction();
  // Keep types that are no longer in Settings so they aren't lost.
  const options = [...new Set([...serviceCategories.map((c) => c.name), ...types])];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateJobCard(job.id, { odometerIn: odometer, serviceTypes: types.join(', '), reportedIssues: notes }), onClose);
      }}
      className="space-y-4 p-6"
    >
      <p className="text-sm text-slate-600">
        <Plate>{job.plateNumber}</Plate> <span className="ml-1">{job.makeModel}</span> — {job.customerName}
      </p>
      <div>
        <label className={labelCls}>Odometer Reading (km)</label>
        <input
          type="number"
          min={0}
          value={odometer || ''}
          placeholder="e.g. 12500"
          onChange={(e) => setOdometer(Number(e.target.value))}
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls}>
          Service Type <span className="font-normal text-slate-400">(select one or more)</span>
        </label>
        <ServiceTypeSelect options={options} selected={types} onToggle={toggle} />
      </div>
      <div>
        <label className={labelCls}>Description</label>
        <textarea
          rows={4}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Extra notes — noises, oil leak, brake wear, customer requests…"
          className={inputCls}
        />
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Save Changes" pending={pending} />
    </form>
  );
}

/** Invoiced + Completed job: everything is locked except the next service reminder and the Employee No. on each spare-part line. */
function CompletedJobForm({ job, serviceCategories, onClose }: { job: JobCard; serviceCategories: string[]; onClose: () => void }) {
  const { pending, run } = useAction();
  const staff = useLaborStaff();
  const [lines, setLines] = useState<{ lineId: number; name: string; qty: number; employeeNo: string | null; staffName: string | null }[] | null>(null);
  const [nos, setNos] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState<CompletedJobReminder | null>(null);
  const [wantReminder, setWantReminder] = useState(false);
  const [date, setDate] = useState('');
  const [services, setServices] = useState<string[]>([]);
  const [km, setKm] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    Promise.all([getJobInvoicePartLines(job.id), getCompletedJobReminder(job.id)])
      .then(([l, r]) => {
        if (!alive) return;
        setLines(l);
        setNos(Object.fromEntries(l.map((x) => [x.lineId, x.employeeNo ?? ''])));
        setSaved(r);
        setWantReminder(!!r.date);
        setDate(r.date ?? '');
        setServices(r.services);
        setKm(r.nextServiceKm ? String(r.nextServiceKm) : '');
      })
      .catch(() => alive && setError('Could not load this invoice.'));
    return () => {
      alive = false;
    };
  }, [job.id]);

  const changes = (lines ?? [])
    .filter((l) => (nos[l.lineId] ?? '').trim() !== (l.employeeNo ?? ''))
    .map((l) => ({ lineId: l.lineId, employeeNo: nos[l.lineId] ?? '' }));
  const unknown = changes.some((c) => c.employeeNo.trim() && !staff.some((s) => s.employeeNo?.toUpperCase() === c.employeeNo.trim()));
  const newDate = wantReminder ? date : '';
  const reminderChanged =
    !!saved &&
    (newDate !== (saved.date ?? '') ||
      (wantReminder && services.join(', ') !== saved.services.join(', ')) ||
      km !== (saved.nextServiceKm ? String(saved.nextServiceKm) : ''));

  const save = () =>
    run(async () => {
      if (reminderChanged) {
        const r = await saveCompletedJobReminder(job.id, {
          reminderDate: newDate || null,
          services: wantReminder ? services.join(', ') : '',
          nextServiceKm: km || null,
        });
        if (!r.ok || !changes.length) return r;
      }
      return saveJobPartEmployees(job.id, changes);
    }, onClose);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-4 p-6"
    >
      {error && <p className="text-xs text-rose-600">{error}</p>}
      {!saved && !error && <p className="text-xs text-slate-400">Loading…</p>}
      {saved && (
        <div className="space-y-3 rounded-lg border border-slate-200 p-3">
          <span className="block text-xs font-semibold text-slate-700">Next service reminder</span>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="flex w-fit cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={wantReminder}
                  onChange={(e) => {
                    setWantReminder(e.target.checked);
                    if (!e.target.checked) {
                      setDate('');
                      setServices([]);
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                />
                Set next service reminder
              </label>
              <div className="mt-2">
                <ServiceTypeSelect
                  options={serviceCategories}
                  selected={services}
                  onToggle={(name) => {
                    const next = services.includes(name) ? services.filter((x) => x !== name) : [...services, name];
                    setServices(next);
                    if (next.length) setWantReminder(true);
                  }}
                  placeholder="Select next service"
                />
              </div>
            </div>
            {wantReminder && (
              <div>
                <label className={labelCls}>Next service date</label>
                <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
              </div>
            )}
            <div>
              <label className={labelCls}>Next Service (km)</label>
              <input type="number" min={1} step={1} value={km} onChange={(e) => setKm(e.target.value)} placeholder="e.g. 14,000" className={inputCls} />
            </div>
          </div>
        </div>
      )}

      {lines && lines.length > 0 && (
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-slate-700">Employee No. on parts</span>
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {lines.map((l) => {
              const typed = (nos[l.lineId] ?? '').trim();
              const match = typed ? staff.find((s) => s.employeeNo?.toUpperCase() === typed) : null;
              const bad = !!typed && !match && staff.length > 0;
              return (
                <div key={l.lineId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span className="min-w-0 flex-1 text-slate-800">
                    {l.name} <span className="text-slate-400">× {l.qty}</span>
                  </span>
                  <span className="w-56">
                    <input
                      value={nos[l.lineId] ?? ''}
                      onChange={(e) => setNos((n) => ({ ...n, [l.lineId]: e.target.value.toUpperCase() }))}
                      maxLength={20}
                      placeholder="Emp. No."
                      className={`${inputCls} py-1.5 font-mono text-xs uppercase ${bad ? 'border-rose-300 bg-rose-50' : ''}`}
                    />
                    <span className={`mt-0.5 block truncate text-[10px] ${bad ? 'text-rose-600' : 'text-slate-500'}`}>
                      {typed ? (match?.name ?? (bad ? 'No such employee' : '')) : 'No employee'}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <ModalFooter onCancel={onClose} submitLabel="Save Changes" pending={pending} disabled={(!changes.length && !reminderChanged) || unknown} />
    </form>
  );
}
