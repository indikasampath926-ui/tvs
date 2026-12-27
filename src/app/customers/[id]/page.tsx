import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getBikes, getCustomer, getInvoices, getJobCards } from '@/lib/data';
import { calcItemsSubtotal, formatDateTime, formatLKR, isoDate } from '@/lib/format';
import { Badge, EmptyRow, JobStatusBadge, Plate, cardCls, theadRowCls } from '@/components/ui';
import { EditCustomerButton } from './EditCustomerButton';
import { requirePage } from '@/lib/session';
import { hasPerm } from '@/lib/permissions';
import { getWarrantyStock } from '@/lib/warranty-data';

export default async function CustomerHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage('customers');
  const customerId = Number((await params).id);
  if (!Number.isInteger(customerId) || customerId < 1) notFound();
  const customer = await getCustomer(customerId);
  if (!customer) notFound();

  const [bikes, jobs, invoices] = await Promise.all([getBikes(customerId), getJobCards({ customerId }), getInvoices({ customerId })]);
  // Warranty claim parts kept for this customer's bikes (Spare Parts → Warranty Replacement Stock).
  const warranty = await getWarrantyStock({ bikeIds: bikes.map((b) => b.id) });
  const canSeeStock = hasPerm(user.permissions, 'inventory');
  const outstanding = invoices.reduce((s, i) => s + Math.max(0, i.totalAmount - i.paidAmount), 0);
  const lifetime = invoices.reduce((s, i) => s + i.totalAmount, 0);

  return (
    <>
      <Link href="/customers" className="text-xs font-medium text-blue-600 hover:underline">
        ← Back to customers
      </Link>

      <div className={`${cardCls} flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-start`}>
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-900">{customer.name}</h2>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{customer.code}</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            📞 {customer.phone} • 🪪 NIC: {customer.nic || 'N/A'} • 📍 {customer.address || '—'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {bikes.map((b) => (
              <span key={b.id} className="flex items-center gap-1.5 text-xs text-slate-600">
                <Plate>{b.plateNumber}</Plate> {b.makeModel} ({b.mileage.toLocaleString()} km)
              </span>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          <div className="text-left text-xs sm:text-right">
            <div className="text-slate-500">Lifetime billed</div>
            <div className="text-base font-bold text-slate-900">{formatLKR(lifetime)}</div>
            {outstanding > 0 && <div className="font-semibold text-amber-700">Outstanding: {formatLKR(outstanding)}</div>}
          </div>
          <EditCustomerButton customer={customer} />
        </div>
      </div>

      <section className={`${cardCls} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Service History — Job Cards ({jobs.length})</h3>
          <Link href={`/job-cards?new=1&customer=${customer.id}`} className="text-xs font-medium text-blue-600 hover:underline">
            + New Job Card
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Job #</th>
                <th className="px-4 py-3">Bike</th>
                <th className="px-4 py-3 text-right">Odometer</th>
                <th className="px-4 py-3">Reported Issues</th>
                <th className="px-4 py-3">Mechanic</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {jobs.length === 0 && <EmptyRow colSpan={9}>No job cards recorded yet.</EmptyRow>}
              {jobs.map((j) => (
                <tr key={j.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">{formatDateTime(j.createdAt)}</td>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap text-slate-900">{j.jobNumber}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <Plate>{j.plateNumber}</Plate>
                  </td>
                  <td className="px-4 py-3 text-right text-xs whitespace-nowrap text-slate-600">{j.odometerIn.toLocaleString()} km</td>
                  <td className="max-w-xs px-4 py-3 text-xs text-slate-600">
                    <span className="line-clamp-2" title={[j.serviceTypes, j.reportedIssues].filter(Boolean).join(' — ')}>
                      {j.serviceTypes && <strong className="font-semibold text-slate-700">{j.serviceTypes}</strong>}
                      {j.serviceTypes && j.reportedIssues ? ' — ' : ''}
                      {j.reportedIssues}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-700">{j.mechanicName ?? 'Unassigned'}</td>
                  <td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-slate-900">{formatLKR(calcItemsSubtotal(j.items))}</td>
                  <td className="px-4 py-3">
                    <JobStatusBadge status={j.status} />
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{j.invoiceNumber ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {warranty.length > 0 && (
        <section className={`${cardCls} overflow-hidden`}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <h3 className="text-sm font-semibold text-slate-900">🛡 Warranty Replacement Parts ({warranty.length})</h3>
            {canSeeStock && (
              <Link href="/inventory/warranty" className="text-xs font-medium text-blue-600 hover:underline">
                Open Warranty Stock
              </Link>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={theadRowCls}>
                  <th className="px-4 py-3">Received</th>
                  <th className="px-4 py-3">Ref</th>
                  <th className="px-4 py-3">Bike</th>
                  <th className="px-4 py-3">Part</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3">Claim / Job</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {warranty.map((w) => (
                  <tr key={w.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">{w.receivedDate}</td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold whitespace-nowrap text-slate-900">{w.refNumber}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Plate>{w.plateNumber}</Plate>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-900">{w.partName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{w.sku}</div>
                      {w.fault && <div className="text-[11px] text-slate-500">Fault: {w.fault}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{w.qty}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {w.claimNo ? `Claim ${w.claimNo}` : '—'}
                      {w.jobNumber && <div className="text-slate-500">{w.jobNumber}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <Badge
                        cls={
                          w.status === 'In Stock'
                            ? 'border-violet-200 bg-violet-50 text-violet-700'
                            : w.status === 'Fitted'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                        }
                      >
                        {w.status}
                      </Badge>
                      {w.closedDate && <div className="mt-0.5 text-[11px] text-slate-500">{w.closedDate}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className={`${cardCls} overflow-hidden`}>
        <div className="border-b border-slate-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Invoices &amp; Credit History ({invoices.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Job #</th>
                <th className="px-4 py-3">Bike</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {invoices.length === 0 && <EmptyRow colSpan={9}>No invoices issued yet.</EmptyRow>}
              {invoices.map((inv) => {
                const bal = Math.max(0, Math.round((inv.totalAmount - inv.paidAmount) * 100) / 100);
                const methods = [...new Set(inv.payments.map((p) => p.method as string))];
                if (bal > 0) methods.push('Credit');
                const overdue = bal > 0 && inv.dueDate < isoDate();
                return (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-500">{inv.date}</td>
                    <td className="px-4 py-3 font-semibold whitespace-nowrap text-slate-900">{inv.invoiceNumber}</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{inv.jobNumber ?? 'POS'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Plate>{inv.plateNumber}</Plate>
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-600">{methods.length ? methods.join(' + ') : inv.paymentMethod}</td>
                    <td className="px-4 py-3 text-right font-medium whitespace-nowrap text-slate-900">{formatLKR(inv.totalAmount)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap text-emerald-700">{formatLKR(inv.paidAmount)}</td>
                    <td className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${bal > 0 ? 'text-amber-700' : 'text-slate-400'}`}>{formatLKR(bal)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {bal > 0 ? (
                        <>
                          <Badge cls="border-amber-200 bg-amber-50 text-amber-800">{inv.status}</Badge>
                          <div className={`mt-0.5 text-[11px] ${overdue ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>
                            Due {inv.dueDate}
                            {overdue && ' (overdue)'}
                          </div>
                        </>
                      ) : (
                        <Badge cls="border-emerald-200 bg-emerald-50 text-emerald-700">Paid</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
