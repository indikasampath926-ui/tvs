'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Bike as BikeIcon, ChevronLeft, ChevronRight, Search, UserPlus, Wrench } from 'lucide-react';
import { addBike, registerCustomer } from '@/actions/customers';
import { Modal, ModalFooter, Plate, btn, cardCls, formToObject, inputCls, labelCls, useAction } from '@/components/ui';
import { isoDate } from '@/lib/format';
import type { Bike, Customer } from '@/lib/types';
import { PlateInput } from '@/components/PlateInput';

const PAGE_SIZE = 6;

export function CustomersView({ customers, bikes, jobCounts }: { customers: Customer[]; bikes: Bike[]; jobCounts: Record<number, number> }) {
  const [q, setQ] = useState('');
  const [registerOpen, setRegisterOpen] = useState(false);
  const [bikeFor, setBikeFor] = useState<Customer | null>(null);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return customers;
    return customers.filter((c) => {
      const own = bikes.filter((b) => b.customerId === c.id);
      return (
        [c.name, c.phone, c.nic ?? '', c.code].some((v) => v.toLowerCase().includes(s)) ||
        own.some((b) => b.plateNumber.toLowerCase().includes(s) || b.makeModel.toLowerCase().includes(s))
      );
    });
  }, [q, customers, bikes]);

  // 6 cards per page; a new search starts again at page 1.
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center`}>
        <div className="relative max-w-md flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, phone, NIC, or plate (e.g. WP BAA-4821)…"
            className={`${inputCls} pl-9`}
          />
        </div>
        <button onClick={() => setRegisterOpen(true)} className={btn('primary')}>
          <UserPlus className="h-4 w-4" />
          Register Customer & Bike
        </button>
      </div>

      {filtered.length === 0 && <div className={`${cardCls} p-10 text-center text-sm text-slate-400`}>No customers match your search.</div>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {visible.map((cust) => {
          const own = bikes.filter((b) => b.customerId === cust.id);
          return (
            <div key={cust.id} className={`${cardCls} flex flex-col space-y-4 p-5`}>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">Registered Motorcycles ({own.length})</span>
                  <button onClick={() => setBikeFor(cust)} className="text-xs font-medium text-blue-600 hover:underline">
                    + Add Bike
                  </button>
                </div>
                <div className="space-y-2">
                  {own.map((b) => (
                    <div key={b.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 p-2.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Plate>{b.plateNumber}</Plate>
                          <span className="text-xs font-semibold text-slate-800">{b.makeModel}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Odometer: <strong className="text-slate-700">{b.mileage.toLocaleString()} km</strong> • Chassis: {b.chassisNo || 'N/A'}
                        </p>
                      </div>
                      <Link
                        href={`/job-cards?new=1&customer=${cust.id}&bike=${b.id}`}
                        title="Create Job Card"
                        className="rounded-md border border-transparent p-1.5 text-slate-600 transition-all hover:border-slate-200 hover:bg-white hover:text-blue-600"
                      >
                        <Wrench className="h-4 w-4" />
                      </Link>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-start justify-between gap-2 border-t border-slate-100 pt-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">{cust.name}</h3>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{cust.code}</span>
                  </div>
                  <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
                    <span>📞 {cust.phone}</span>
                    <span>🪪 NIC: {cust.nic || 'N/A'}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">📍 {cust.address || '—'}</p>
                </div>
                <Link
                  href={`/customers/${cust.id}`}
                  className="shrink-0 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-100"
                >
                  Service History ({jobCounts[cust.id] ?? 0})
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {pageCount > 1 && (
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <p className="text-xs text-slate-500">
            Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, filtered.length)} of {filtered.length} customers
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" onClick={() => setPage(current - 1)} disabled={current === 1} className={btn('secondary', 'sm')}>
              <ChevronLeft className="h-4 w-4" /> Previous
            </button>
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPage(n)}
                aria-current={n === current ? 'page' : undefined}
                className={`h-8 min-w-8 rounded-lg px-2 text-xs font-medium ${
                  n === current ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {n}
              </button>
            ))}
            <button type="button" onClick={() => setPage(current + 1)} disabled={current === pageCount} className={btn('secondary', 'sm')}>
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <Modal open={registerOpen} onClose={() => setRegisterOpen(false)} title="Register New Customer & Motorcycle">
        <RegisterForm onClose={() => setRegisterOpen(false)} />
      </Modal>
      <Modal open={!!bikeFor} onClose={() => setBikeFor(null)} title={`Add Motorcycle — ${bikeFor?.name ?? ''}`}>
        {bikeFor && <AddBikeForm customer={bikeFor} onClose={() => setBikeFor(null)} />}
      </Modal>
    </>
  );
}

function BikeFields() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label className={labelCls}>Registration Plate No *</label>
        <PlateInput required name="plateNumber" />
      </div>
      <div>
        <label className={labelCls}>Make & Model *</label>
        <input required name="makeModel" placeholder="e.g. Bajaj Pulsar N160" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Current Odometer (km) *</label>
        <input required type="number" min={0} name="mileage" placeholder="e.g. 15400" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Service Reminder</label>
        {/* Optional: the 🔔 shows this bike on the chosen date (Service Reminders page lists them all). */}
        <input type="date" name="reminderDate" min={isoDate()} className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Model Year</label>
        <input name="year" maxLength={4} placeholder="e.g. 2023" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Chassis / Frame No</label>
        <input name="chassisNo" placeholder="Optional" className={`${inputCls} uppercase`} />
      </div>
      <div>
        <label className={labelCls}>Engine No</label>
        <input name="engineNo" placeholder="Optional" className={`${inputCls} uppercase`} />
      </div>
    </div>
  );
}

function bikeFrom(f: Record<string, string>) {
  return { plateNumber: f.plateNumber, makeModel: f.makeModel, mileage: f.mileage, year: f.year, chassisNo: f.chassisNo, engineNo: f.engineNo, reminderDate: f.reminderDate };
}

function RegisterForm({ onClose }: { onClose: () => void }) {
  const { pending, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = formToObject(e.currentTarget);
        run(() => registerCustomer({ name: f.name, phone: f.phone, nic: f.nic, address: f.address }, bikeFrom(f)), onClose);
      }}
      className="space-y-5 p-6"
    >
      <div>
        <h4 className="mb-3 text-xs font-semibold tracking-wider text-blue-600 uppercase">1. Customer Details</h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Full Name *</label>
            <input required name="name" placeholder="e.g. Kasun Wickramasinghe" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Mobile Number *</label>
            <input required name="phone" placeholder="e.g. 077 123 4567" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>NIC Number</label>
            <input name="nic" placeholder="e.g. 199412304512" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Address</label>
            <input name="address" placeholder="e.g. No. 15, Main Street, Kuruwita" className={inputCls} />
          </div>
        </div>
      </div>
      <div className="border-t border-slate-100 pt-3">
        <h4 className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-blue-600 uppercase">
          <BikeIcon className="h-3.5 w-3.5" /> 2. Primary Motorcycle Details
        </h4>
        <BikeFields />
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Save Registration" pending={pending} />
    </form>
  );
}

function AddBikeForm({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { pending, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = formToObject(e.currentTarget);
        run(() => addBike(customer.id, bikeFrom(f)), onClose);
      }}
      className="space-y-5 p-6"
    >
      <BikeFields />
      <ModalFooter onCancel={onClose} submitLabel="Add Motorcycle" pending={pending} />
    </form>
  );
}
