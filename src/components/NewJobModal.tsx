'use client';

import { useState } from 'react';
import { createJobCard } from '@/actions/jobs';
import { CustomerBikeSelect, defaultSelection } from './CustomerBikeSelect';
import { Modal, ModalFooter, formToObject, inputCls, labelCls, useAction } from './ui';
import type { Bike, Customer, Staff } from '@/lib/types';

export function NewJobModal({
  open,
  onClose,
  customers,
  bikes,
  staff,
  initialCustomerId,
  initialBikeId,
}: {
  open: boolean;
  onClose: () => void;
  customers: Customer[];
  bikes: Bike[];
  staff: Staff[];
  initialCustomerId?: number;
  initialBikeId?: number;
}) {
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="Open New Workshop Job Card">
      <NewJobForm {...{ onClose, customers, bikes, staff, initialCustomerId, initialBikeId }} />
    </Modal>
  );
}

function NewJobForm({
  onClose,
  customers,
  bikes,
  staff,
  initialCustomerId,
  initialBikeId,
}: Omit<Parameters<typeof NewJobModal>[0], 'open'>) {
  const [sel, setSel] = useState(() => defaultSelection(bikes, customers, initialCustomerId, initialBikeId));
  const [odometer, setOdometer] = useState(() => bikes.find((b) => b.id === sel.bikeId)?.mileage ?? 0);
  const { pending, run } = useAction();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = formToObject(e.currentTarget);
    run(
      () =>
        createJobCard({
          customerId: sel.customerId,
          bikeId: sel.bikeId,
          mechanicId: Number(f.mechanicId),
          odometerIn: odometer,
          reportedIssues: f.reportedIssues,
          laborName: f.laborName,
          laborPrice: f.laborPrice,
        }),
      onClose,
    );
  };

  if (customers.length === 0) {
    return <p className="p-6 text-sm text-slate-500">Register a customer and motorcycle first.</p>;
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-6">
      <CustomerBikeSelect
        customers={customers}
        bikes={bikes}
        customerId={sel.customerId}
        bikeId={sel.bikeId}
        onChange={(customerId, bikeId) => {
          setSel({ customerId, bikeId });
          setOdometer(bikes.find((b) => b.id === bikeId)?.mileage ?? 0);
        }}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Assign Mechanic *</label>
          <select required name="mechanicId" className={inputCls}>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.role})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Odometer Reading (km) *</label>
          <input required type="number" min={0} value={odometer} onChange={(e) => setOdometer(Number(e.target.value))} className={inputCls} />
        </div>
      </div>
      <div>
        <label className={labelCls}>Customer Complaints / Reported Issues *</label>
        <textarea required name="reportedIssues" rows={3} placeholder="Describe service requirements, noises, oil leak, brake wear…" className={inputCls} />
      </div>
      <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Initial Service / Labor Description</label>
          <input name="laborName" defaultValue="General Service & Inspection" className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Initial Labor Charge (LKR)</label>
          <input type="number" min={0} name="laborPrice" defaultValue={1500} className={inputCls} />
        </div>
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Open Job Card" pending={pending} disabled={!sel.bikeId} />
    </form>
  );
}
