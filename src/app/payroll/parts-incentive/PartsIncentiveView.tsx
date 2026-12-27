'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, FileText, ListChecks, Pencil, Trash2, Wrench, X } from 'lucide-react';
import { getIncentiveInvoice, saveLabourIncentive, savePartsIncentive, setPartLineEmployee } from '@/actions/parts-incentive';
import { InvoicePrintModal } from '@/components/InvoicePrint';
import { EmptyRow, Modal, btn, cardCls, inputCls, theadRowCls, useAction } from '@/components/ui';
import { InfoTip } from '@/components/InfoTip';
import { useToast } from '@/components/Toast';
import { useCan } from '@/components/Permissions';
import { formatLKR, monthLabel } from '@/lib/format';
import { calcLabourIncentive, calcPartsIncentive } from '@/lib/payroll';
import type { IncentiveMode, Invoice, LabourIncentiveLine, LabourIncentiveRow, PartsIncentiveLine, PartsIncentiveRow } from '@/lib/types';

/**
 * Parts Incentive: for each employee, the spare parts sold in the month on invoices where their Employee No. was entered,
 * with an incentive of either a % of the net income (revenue − cost) or a fixed amount (Rs.).
 */
export function PartsIncentiveView({
  month,
  rows,
  lines,
  labourRows,
  labourLines,
}: {
  month: string;
  rows: PartsIncentiveRow[];
  lines: PartsIncentiveLine[];
  labourRows: LabourIncentiveRow[];
  labourLines: LabourIncentiveLine[];
}) {
  const router = useRouter();
  const [detailsId, setDetailsId] = useState<number | null>(null);
  const details = rows.find((r) => r.staffId === detailsId) ?? null;

  const totals = rows.reduce(
    (t, r) => ({ qty: t.qty + r.partsQty, revenue: t.revenue + r.revenue, net: t.net + (r.revenue - r.cost), incentive: t.incentive + calcPartsIncentive(r) }),
    { qty: 0, revenue: 0, net: 0, incentive: 0 },
  );

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center`}>
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Incentive ({monthLabel(month)})</h2>
            <p className="text-xs text-slate-500">
              Parts sold on invoices with the employee&apos;s Emp. No. • Revenue: <strong className="text-slate-900">{formatLKR(totals.revenue)}</strong> •
              Total incentive: <strong className="text-emerald-700">{formatLKR(totals.incentive)}</strong>
            </p>
          </div>
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && router.push(`/payroll/parts-incentive?month=${e.target.value}`)}
            className={`${inputCls} w-auto py-1.5 text-xs`}
          />
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3 whitespace-nowrap">Emp. No.</th>
                <th className="px-4 py-3">Employee Name</th>
                <th className="px-4 py-3 text-right">Parts Qty</th>
                <th className="px-4 py-3 text-right">Parts Revenue</th>
                <th className="px-4 py-3 text-right" title="Parts revenue − cost of the parts">
                  Net Income
                </th>
                <th className="px-4 py-3">% / Rs.</th>
                <th className="px-4 py-3 text-right">Incentive</th>
                <th className="px-4 py-3 text-right">Parts Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {rows.length === 0 && <EmptyRow colSpan={8}>No staff members yet.</EmptyRow>}
              {rows.map((r) => {
                const net = r.revenue - r.cost;
                const count = lines.filter((l) => l.staffId === r.staffId).length;
                return (
                  <tr key={r.staffId} className="align-middle hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold whitespace-nowrap text-slate-700">
                      {r.employeeNo || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{r.name}</div>
                      <div className="text-xs text-slate-500">
                        {r.role}
                        {!r.active && <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">Resigned</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">{r.partsQty}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap text-slate-700">{formatLKR(r.revenue)}</td>
                    <td className={`px-4 py-3 text-right font-medium whitespace-nowrap ${net < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{formatLKR(net)}</td>
                    <td className="px-4 py-3">
                      <IncentiveCell
                        key={`${r.staffId}-${month}-${r.mode}-${r.value}`}
                        saved={r}
                        pctHint="% of net"
                        onSave={(mode, value) => savePartsIncentive(r.staffId, month, mode, value)}
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-bold whitespace-nowrap text-emerald-700">{formatLKR(calcPartsIncentive(r))}</td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => setDetailsId(r.staffId)} disabled={!count} className={btn('secondary', 'sm')}>
                        <ListChecks className="h-3.5 w-3.5" /> View ({count})
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm font-semibold text-slate-800">
                <tr>
                  <td colSpan={2} className="px-4 py-2.5 text-right">
                    Total
                  </td>
                  <td className="px-4 py-2.5 text-right">{totals.qty}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatLKR(totals.revenue)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatLKR(totals.net)}</td>
                  <td />
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-emerald-700">{formatLKR(totals.incentive)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <PartsDetailsModal row={details} month={month} lines={lines.filter((l) => l.staffId === detailsId)} onClose={() => setDetailsId(null)} />

      <LabourIncentiveTable month={month} rows={labourRows} lines={labourLines} />
    </>
  );
}

/** Labour Charges Incentive: each mechanic's labour charges for the month (job cards and invoices) and their incentive. */
function LabourIncentiveTable({ month, rows, lines }: { month: string; rows: LabourIncentiveRow[]; lines: LabourIncentiveLine[] }) {
  const [detailsId, setDetailsId] = useState<number | null>(null);
  const details = rows.find((r) => r.staffId === detailsId) ?? null;
  const totals = rows.reduce((t, r) => ({ jobs: t.jobs + r.jobs, charges: t.charges + r.charges, incentive: t.incentive + calcLabourIncentive(r) }), {
    jobs: 0,
    charges: 0,
    incentive: 0,
  });

  return (
    <>
      <div className={`${cardCls} overflow-hidden`}>
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <Wrench className="h-4 w-4 text-blue-600" /> Labour Charges Incentive ({monthLabel(month)})
            <InfoTip width="max-w-sm">
              Labour lines credited to each mechanic: on invoices issued this month, and on job cards opened this month that are not invoiced yet. A line with
              no mechanic chosen counts for the job card&apos;s mechanic. An entry here (Rs. amount, or % of the charges) replaces{' '}
              <strong>Labour Earned</strong> in Payroll for that month; with no entry, Payroll uses the labour charges. A paid payslip is locked.
            </InfoTip>
          </h2>
          <p className="text-xs text-slate-500">
            Labour charges: <strong className="text-slate-900">{formatLKR(totals.charges)}</strong> • Total incentive:{' '}
            <strong className="text-emerald-700">{formatLKR(totals.incentive)}</strong> • An entry replaces Labour Earned in Payroll; empty = the labour charges
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3 whitespace-nowrap">Emp. No.</th>
                <th className="px-4 py-3">Mechanic Name</th>
                <th className="px-4 py-3 text-right">Jobs</th>
                <th className="px-4 py-3 text-right">Labour Charges</th>
                <th className="px-4 py-3">% / Rs.</th>
                <th className="px-4 py-3 text-right">Incentive</th>
                <th className="px-4 py-3 text-right">Labour Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {rows.length === 0 && <EmptyRow colSpan={7}>No mechanics or labour charges this month.</EmptyRow>}
              {rows.map((r) => {
                const count = lines.filter((l) => l.staffId === r.staffId).length;
                return (
                  <tr key={r.staffId} className="align-middle hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold whitespace-nowrap text-slate-700">
                      {r.employeeNo || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{r.name}</div>
                      <div className="text-xs text-slate-500">
                        {r.role}
                        {!r.active && <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">Resigned</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">{r.jobs}</td>
                    <td className="px-4 py-3 text-right font-medium whitespace-nowrap text-slate-900">{formatLKR(r.charges)}</td>
                    <td className="px-4 py-3">
                      <IncentiveCell
                        key={`${r.staffId}-${month}-${r.mode}-${r.value}`}
                        saved={r}
                        pctHint="% of labour"
                        onSave={(mode, value) => saveLabourIncentive(r.staffId, month, mode, value)}
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-bold whitespace-nowrap text-emerald-700">
                      {formatLKR(calcLabourIncentive(r))}
                      <div className="text-[11px] font-normal text-slate-500">
                        {r.mode ? 'Used as Labour Earned' : `No entry — Payroll uses ${formatLKR(r.charges)}`}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => setDetailsId(r.staffId)} disabled={!count} className={btn('secondary', 'sm')}>
                        <ListChecks className="h-3.5 w-3.5" /> View ({count})
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 text-sm font-semibold text-slate-800">
                <tr>
                  <td colSpan={2} className="px-4 py-2.5 text-right">
                    Total
                  </td>
                  <td className="px-4 py-2.5 text-right">{totals.jobs}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatLKR(totals.charges)}</td>
                  <td />
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-emerald-700">{formatLKR(totals.incentive)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      <LabourDetailsModal row={details} month={month} lines={lines.filter((l) => l.staffId === detailsId)} onClose={() => setDetailsId(null)} />
    </>
  );
}

/** Every labour line credited to this mechanic in the month; an invoice number opens the invoice. */
function LabourDetailsModal({ row, month, lines, onClose }: { row: LabourIncentiveRow | null; month: string; lines: LabourIncentiveLine[]; onClose: () => void }) {
  const toast = useToast();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const open = async (id: number) => {
    setLoading(id);
    try {
      const inv = await getIncentiveInvoice(id);
      if (inv) setInvoice(inv);
      else toast('Invoice not found.', 'error');
    } catch {
      toast('Could not open the invoice.', 'error');
    } finally {
      setLoading(null);
    }
  };
  const sum = (f: (l: LabourIncentiveLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  return (
    <>
      <Modal
        open={!!row}
        onClose={onClose}
        title={`Labour by ${row?.name ?? ''}${row?.employeeNo ? ` (${row.employeeNo})` : ''} — ${monthLabel(month)}`}
        size="max-w-5xl"
      >
        <div className="overflow-x-auto p-4 sm:p-6">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-2.5 py-2">Date</th>
                <th className="px-2.5 py-2">Job Card</th>
                <th className="px-2.5 py-2">Invoice</th>
                <th className="px-2.5 py-2">Customer / Bike</th>
                <th className="min-w-40 px-2.5 py-2">Labour</th>
                <th className="px-2.5 py-2 text-right">Qty</th>
                <th className="px-2.5 py-2 text-right">Unit Price</th>
                <th className="px-2.5 py-2 text-right">Discount</th>
                <th className="px-2.5 py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.length === 0 && <EmptyRow colSpan={9}>No labour this month.</EmptyRow>}
              {lines.map((l) => (
                <tr key={`${l.source}${l.lineId}`} className="hover:bg-slate-50/70">
                  <td className="px-2.5 py-2 whitespace-nowrap text-slate-600">{l.date}</td>
                  <td className="px-2.5 py-2 font-mono whitespace-nowrap text-slate-700">{l.jobNumber ?? '—'}</td>
                  <td className="px-2.5 py-2 whitespace-nowrap">
                    {l.invoiceId ? (
                      <button
                        type="button"
                        onClick={() => open(l.invoiceId!)}
                        disabled={loading !== null}
                        title="Open the invoice"
                        className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline disabled:opacity-60"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        {loading === l.invoiceId ? 'Opening…' : l.invoiceNumber}
                      </button>
                    ) : (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">Not invoiced yet</span>
                    )}
                  </td>
                  <td className="px-2.5 py-2 text-slate-700">
                    {l.customerName}
                    {l.plate && <div className="font-mono text-[11px] text-slate-500">{l.plate}</div>}
                  </td>
                  <td className="px-2.5 py-2 text-slate-800">{l.description}</td>
                  <td className="px-2.5 py-2 text-right">{l.qty}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">{formatLKR(l.unitPrice)}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-rose-600">{l.discount ? `- ${formatLKR(l.discount)}` : ''}</td>
                  <td className="px-2.5 py-2 text-right font-semibold whitespace-nowrap text-emerald-700">{formatLKR(l.amount)}</td>
                </tr>
              ))}
            </tbody>
            {lines.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-800">
                <tr>
                  <td colSpan={5} className="px-2.5 py-2 text-right">
                    Total
                  </td>
                  <td className="px-2.5 py-2 text-right">{sum((l) => l.qty)}</td>
                  <td />
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-rose-600">
                    {sum((l) => l.discount) ? `- ${formatLKR(sum((l) => l.discount))}` : ''}
                  </td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-emerald-700">{formatLKR(sum((l) => l.amount))}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Modal>
      <InvoicePrintModal invoice={invoice} onClose={() => setInvoice(null)} />
    </>
  );
}

/** Two tick boxes — % (of net income) or Rs. (fixed amount) — each with its value box. Saves when ticked or when the box is left. */
function IncentiveCell({
  saved: row,
  pctHint,
  onSave,
}: {
  saved: { mode: IncentiveMode | null; value: number };
  pctHint: string;
  onSave: (mode: IncentiveMode, value: string | null) => ReturnType<typeof savePartsIncentive>;
}) {
  const { pending: busy, run } = useAction();
  const canEdit = useCan()('parts_incentive', 'edit');
  const pending = busy || !canEdit;
  const [mode, setMode] = useState<IncentiveMode | null>(row.mode);
  const [pct, setPct] = useState(row.mode === 'pct' ? String(row.value) : '');
  const [amt, setAmt] = useState(row.mode === 'amount' ? String(row.value) : '');
  const savedText = row.mode ? String(row.value) : '';

  const save = (m: IncentiveMode, text: string) => {
    if (m === row.mode && text === savedText) return;
    if (!text && !row.mode) return; // nothing typed and nothing saved yet
    run(() => onSave(m, text === '' ? null : text));
  };
  const tick = (m: IncentiveMode) => {
    if (mode === m) {
      setMode(null);
      if (row.mode) run(() => onSave(m, null));
      return;
    }
    setMode(m);
    save(m, m === 'pct' ? pct : amt);
  };

  const line = (m: IncentiveMode, label: string, value: string, set: (v: string) => void) => (
    <div className="flex items-center gap-1.5">
      <label className="flex w-12 cursor-pointer items-center gap-1 text-xs font-medium text-slate-600">
        <input type="checkbox" checked={mode === m} disabled={pending} onChange={() => tick(m)} className="h-3.5 w-3.5 accent-blue-600" />
        {label}
      </label>
      <input
        type="number"
        min={0}
        max={m === 'pct' ? 100 : undefined}
        step="0.01"
        value={value}
        disabled={pending}
        placeholder={m === 'pct' ? pctHint : 'Amount'}
        onChange={(e) => {
          set(e.target.value);
          if (mode !== m) setMode(m);
        }}
        onBlur={(e) => mode === m && save(m, e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), (e.target as HTMLInputElement).blur())}
        className={`w-24 rounded-lg border px-2 py-1 text-right text-xs focus:border-blue-500 focus:outline-none ${
          mode === m ? 'border-blue-300 bg-white' : 'border-slate-200 bg-slate-50 text-slate-400'
        }`}
      />
    </div>
  );

  return (
    <div className="space-y-1">
      {line('pct', '%', pct, setPct)}
      {line('amount', 'Rs.', amt, setAmt)}
    </div>
  );
}

/** Every part line this employee sold in the month; the invoice number opens the invoice. */
function PartsDetailsModal({ row, month, lines, onClose }: { row: PartsIncentiveRow | null; month: string; lines: PartsIncentiveLine[]; onClose: () => void }) {
  const toast = useToast();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const open = async (id: number) => {
    setLoading(id);
    try {
      const inv = await getIncentiveInvoice(id);
      if (inv) setInvoice(inv);
      else toast('Invoice not found.', 'error');
    } catch {
      toast('Could not open the invoice.', 'error');
    } finally {
      setLoading(null);
    }
  };
  const sum = (f: (l: PartsIncentiveLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  const { pending, run } = useAction();
  const canEdit = useCan()('parts_incentive', 'edit');
  const [editId, setEditId] = useState<number | null>(null);
  const [empNo, setEmpNo] = useState('');
  const saveEmp = (lineId: number) =>
    run(
      () => setPartLineEmployee(lineId, empNo),
      () => setEditId(null),
    );

  return (
    <>
      <Modal
        open={!!row}
        onClose={onClose}
        title={`Parts sold by ${row?.name ?? ''}${row?.employeeNo ? ` (${row.employeeNo})` : ''} — ${monthLabel(month)}`}
        size="max-w-6xl"
      >
        <div className="overflow-x-auto p-4 sm:p-6">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-2.5 py-2">Date</th>
                <th className="px-2.5 py-2">
                  Invoice{' '}
                  <InfoTip>
                    Click an invoice number to see the invoice. Pencil: move a part to another employee (by Employee No.). Bin: remove the employee from it.
                  </InfoTip>
                </th>
                <th className="px-2.5 py-2">Customer</th>
                <th className="min-w-40 px-2.5 py-2">Part</th>
                <th className="px-2.5 py-2 text-right">Qty</th>
                <th className="px-2.5 py-2 text-right">Unit Price</th>
                <th className="px-2.5 py-2 text-right">Discount</th>
                <th className="px-2.5 py-2 text-right">Amount</th>
                <th className="px-2.5 py-2 text-right">
                  Cost <InfoTip>Uses each part&apos;s current cost price.</InfoTip>
                </th>
                <th className="px-2.5 py-2 text-right">Net Income</th>
                <th className="w-36 px-2.5 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.length === 0 && <EmptyRow colSpan={11}>No parts sold this month.</EmptyRow>}
              {lines.map((l) => (
                <tr key={l.lineId} className="hover:bg-slate-50/70">
                  <td className="px-2.5 py-2 whitespace-nowrap text-slate-600">{l.date}</td>
                  <td className="px-2.5 py-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => open(l.invoiceId)}
                      disabled={loading !== null}
                      title="Open the invoice"
                      className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline disabled:opacity-60"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {loading === l.invoiceId ? 'Opening…' : l.invoiceNumber}
                    </button>
                  </td>
                  <td className="px-2.5 py-2 text-slate-700">{l.customerName}</td>
                  <td className="px-2.5 py-2 text-slate-800">{l.partName}</td>
                  <td className="px-2.5 py-2 text-right">{l.qty}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">{formatLKR(l.unitPrice)}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-rose-600">{l.discount ? `- ${formatLKR(l.discount)}` : ''}</td>
                  <td className="px-2.5 py-2 text-right font-medium whitespace-nowrap">{formatLKR(l.amount)}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-slate-500">{formatLKR(l.cost)}</td>
                  <td className={`px-2.5 py-2 text-right font-semibold whitespace-nowrap ${l.amount - l.cost < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {formatLKR(l.amount - l.cost)}
                  </td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">
                    {!canEdit ? null : editId === l.lineId ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          saveEmp(l.lineId);
                        }}
                        className="inline-flex items-center gap-1"
                      >
                        <input
                          autoFocus
                          value={empNo}
                          onChange={(e) => setEmpNo(e.target.value.toUpperCase())}
                          maxLength={20}
                          placeholder="Emp. No."
                          className="w-20 rounded-lg border border-blue-300 px-2 py-1 font-mono text-xs uppercase focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={pending || !empNo.trim()}
                          title="Move to this employee"
                          className="text-emerald-600 hover:text-emerald-800 disabled:opacity-40"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => setEditId(null)} title="Cancel" className="text-slate-400 hover:text-slate-700">
                          <X className="h-4 w-4" />
                        </button>
                      </form>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            setEditId(l.lineId);
                            setEmpNo('');
                          }}
                          title="Move this part to another employee (enter their Employee No.)"
                          className="text-blue-600 hover:text-blue-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() =>
                            confirm(
                              `Remove ${row?.name ?? 'this employee'} from "${l.partName}" on ${l.invoiceNumber}? It will no longer count for their parts incentive.`,
                            ) && run(() => setPartLineEmployee(l.lineId, ''))
                          }
                          title="Remove the employee from this part"
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            {lines.length > 0 && (
              <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-800">
                <tr>
                  <td colSpan={4} className="px-2.5 py-2 text-right">
                    Total
                  </td>
                  <td className="px-2.5 py-2 text-right">{sum((l) => l.qty)}</td>
                  <td />
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-rose-600">
                    {sum((l) => l.discount) ? `- ${formatLKR(sum((l) => l.discount))}` : ''}
                  </td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">{formatLKR(sum((l) => l.amount))}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-slate-500">{formatLKR(sum((l) => l.cost))}</td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap text-emerald-700">{formatLKR(sum((l) => l.amount - l.cost))}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Modal>
      <InvoicePrintModal invoice={invoice} onClose={() => setInvoice(null)} />
    </>
  );
}
