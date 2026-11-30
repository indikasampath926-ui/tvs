'use client';

import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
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
  // true = register a new bike + customer with this job card; false = pick a registered bike.
  const [isNew, setIsNew] = useState(() => bikes.length === 0);
  const [sel, setSel] = useState(() => defaultSelection(bikes, customers, initialCustomerId, initialBikeId));
  const [odometer, setOdometer] = useState(() => bikes.find((b) => b.id === sel.bikeId)?.mileage ?? 0);
  const { pending, run } = useAction();

  const switchMode = (toNew: boolean) => {
    setIsNew(toNew);
    setOdometer(toNew ? 0 : (bikes.find((b) => b.id === sel.bikeId)?.mileage ?? 0));
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = formToObject(e.currentTarget);
    run(
      () =>
        createJobCard({
          customerId: isNew ? 0 : sel.customerId,
          newCustomer: isNew ?{ name: f.name, phone: f.phone, nic: f.nic, address: f.address } : undefined,
          bikeId: isNew ? 0 : sel.bikeId,
          newBike: isNew
            ? { plateNumber: f.plateNumber, makeModel: f.makeModel, year: f.year, chassisNo: f.chassisNo, engineNo: f.engineNo }
            : undefined,
          mechanicId: Number(f.mechanicId),
          odometerIn: odometer,
          reportedIssues: f.reportedIssues,
        }),
      onClose,
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4 p-6">
      {!isNew && (
        <CustomerBikeSelect
          customers={customers}
          bikes={bikes}
          customerId={sel.customerId}
          bikeId={sel.bikeId}
          onChange={(customerId, bikeId) => {
            setSel({ customerId, bikeId });
            setOdometer(bikes.find((b) => b.id === bikeId)?.mileage ?? 0);
          }}
          onNewBike={() => switchMode(true)}
        />
      )}

      {isNew && (
        <>
          <Section
            title="New Motorcycle Details"
            action={
              bikes.length > 0 && (
                <button
                  type="button"
                  onClick={() => switchMode(false)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Select registered bike
                </button>
              )
            }
          >
            <div>
              <label className={labelCls}>Registration Plate No *</label>
              <input required name="plateNumber" placeholder="e.g. WP BGH-5512" className={`${inputCls} uppercase`} />
            </div>
            <div>
              <label className={labelCls}>Make & Model</label>
              <input name="makeModel" placeholder="e.g. Bajaj Pulsar N160" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Model Year</label>
              <input name="year" maxLength={4} placeholder="e.g. 2023" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Chassis / Frame No</label>
              <input name="chassisNo" placeholder="Optional" className={`${inputCls} uppercase`} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Engine No</label>
              <input name="engineNo" placeholder="Optional" className={`${inputCls} uppercase`} />
            </div>
          </Section>

          <Section title="New Customer Details">
            <div>
              <label className={labelCls}>Full Name</label>
              <input name="name" placeholder="e.g. Kasun Wickramasinghe" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Mobile Number</label>
              <input name="phone" placeholder="e.g. 077 123 4567" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>NIC Number</label>
              <input name="nic" placeholder="e.g. 199412304512" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Address</label>
              <input name="address" placeholder="Optional" className={inputCls} />
            </div>
          </Section>
        </>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Assign Mechanic</label>
          <select name="mechanicId" defaultValue="" className={inputCls}>
            <option value="">
              Select mechanic
            </option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.role})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Odometer Reading (km)</label>
          <input type="number" min={0} value={odometer} onChange={(e) => setOdometer(Number(e.target.value))} className={inputCls} />
        </div>
      </div>
      <div>
        <label className={labelCls}>Description</label>
        <textarea name="reportedIssues" rows={3} placeholder="Describe service requirements, noises, oil leak, brake wear…" className={inputCls} />
      </div>
      <ModalFooter onCancel={onClose} submitLabel="Open Job Card" pending={pending} disabled={!isNew && (!sel.customerId || !sel.bikeId)} />
    </form>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold tracking-wider text-blue-600 uppercase">{title}</h4>
        {action}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}
