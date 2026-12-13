'use client';

import { useState } from 'react';
import { ArrowLeft, BellRing, TriangleAlert } from 'lucide-react';
import { formatLKR } from '@/lib/format';
import { createJobCard } from '@/actions/jobs';
import { CustomerBikeSelect, defaultSelection } from './CustomerBikeSelect';
import { CreditBillsModal } from './CreditBillsModal';
import { Modal, ModalFooter, formToObject, inputCls, labelCls, useAction } from './ui';
import type { Bike, Customer, ServiceCategory, Staff } from '@/lib/types';
import { PlateFields } from './PlateFields';
import { BikeModelSelect } from '@/components/BikeModelSelect';
import { ServiceTypeSelect } from '@/components/ServiceTypeSelect';

export function NewJobModal({
  open,
  onClose,
  onCreated,
  customers,
  bikes,
  staff,
  serviceCategories,
  creditByCustomer,
  reminderNotes,
  initialCustomerId,
  initialBikeId,
}: {
  open: boolean;
  onClose: () => void;
  /** Called after the job card is saved (not on Cancel). */
  onCreated?: () => void;
  customers: Customer[];
  bikes: Bike[];
  staff: Staff[];
  /** Settings → Service Types; picks are added to the description. */
  serviceCategories: ServiceCategory[];
  /** Unpaid credit per customer — a red warning shows when their bike is picked. */
  creditByCustomer?: Record<number, { amount: number; bills: number }>;
  /** Pending service reminder notes per bike — shown under the description. */
  reminderNotes?: Record<number, { date: string; note: string }[]>;
  initialCustomerId?: number;
  initialBikeId?: number;
}) {
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="Open New Workshop Job Card">
      <NewJobForm {...{ onClose, onCreated, customers, bikes, staff, serviceCategories, creditByCustomer, reminderNotes, initialCustomerId, initialBikeId }} />
    </Modal>
  );
}

function NewJobForm({
  onClose,
  onCreated,
  customers,
  bikes,
  staff,
  serviceCategories,
  creditByCustomer,
  reminderNotes,
  initialCustomerId,
  initialBikeId,
}: Omit<Parameters<typeof NewJobModal>[0], 'open'>) {
  // true = register a new bike + customer with this job card; false = pick a registered bike.
  const [isNew, setIsNew] = useState(() => bikes.length === 0);
  const [sel, setSel] = useState(() => defaultSelection(bikes, customers, initialCustomerId, initialBikeId));
  const [odometer, setOdometer] = useState(() => bikes.find((b) => b.id === sel.bikeId)?.mileage ?? 0);
  const [description, setDescription] = useState('');
  // Unpaid credit of the selected bike's owner (shown as a red note).
  const credit = sel.customerId ? creditByCustomer?.[sel.customerId] : undefined;
  const [creditOpen, setCreditOpen] = useState(false);
  const owner = customers.find((c) => c.id === sel.customerId);
  const { pending, run } = useAction();

  /** Selected service types are saved on their own; the description is only for extra notes. */
  const [serviceTypes, setServiceTypes] = useState<string[]>([]);
  const toggleCategory = (name: string) => setServiceTypes((t) => (t.includes(name) ? t.filter((x) => x !== name) : [...t, name]));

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
          newCustomer: isNew ? { name: f.name, phone: f.phone, nic: f.nic, address: f.address } : undefined,
          bikeId: isNew ? 0 : sel.bikeId,
          newBike: isNew
            ? { plateNumber: f.plateNumber, tempNumber: f.tempNumber, makeModel: f.makeModel, year: f.year, chassisNo: f.chassisNo, engineNo: f.engineNo }
            : undefined,
          odometerIn: odometer,
          serviceTypes: serviceTypes.join(', '),
          reportedIssues: description,
        }),
      () => {
        onClose();
        onCreated?.();
      },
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
      {!isNew && sel.bikeId > 0 && credit && (
        <button
          type="button"
          onClick={() => setCreditOpen(true)}
          title="Open the unpaid bills"
          className="-mt-2 flex w-full items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-100"
        >
          <TriangleAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            {owner?.name ?? 'This customer'} has unpaid credit of <strong>{formatLKR(credit.amount)}</strong> on {credit.bills} bill
            {credit.bills === 1 ? '' : 's'}.
          </span>
          <span className="shrink-0 font-semibold underline">View bill{credit.bills === 1 ? '' : 's'}</span>
        </button>
      )}
      {sel.customerId > 0 && <CreditBillsModal open={creditOpen} customerId={sel.customerId} name={owner?.name} onClose={() => setCreditOpen(false)} />}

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
            <PlateFields />
            <div>
              <label className={labelCls}>Model</label>
              <BikeModelSelect name="makeModel" />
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
      </div>
      <div>
        <label className={labelCls}>
          Service Type <span className="font-normal text-slate-400">(select one or more)</span>
        </label>
        <ServiceTypeSelect options={serviceCategories.map((c) => c.name)} selected={serviceTypes} onToggle={toggleCategory} />
      </div>
      <div>
        <label className={labelCls}>Description</label>
        <textarea
          name="reportedIssues"
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Extra notes — noises, oil leak, brake wear, customer requests…"
          className={inputCls}
        />
        {/* Notes from this bike's pending service reminders (e.g. "Full Service, Oil Change"). */}
        {!isNew && sel.bikeId > 0 && (reminderNotes?.[sel.bikeId]?.length ?? 0) > 0 && (
          <div className="mt-2 space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-amber-700 uppercase">
              <BellRing className="h-3.5 w-3.5" /> Service reminder note
            </p>
            {reminderNotes![sel.bikeId].map((r, i) => (
              <p key={i} className="text-sm text-slate-800">
                <span className="mr-1.5 text-xs text-slate-500">{r.date}</span>
                {r.note}
              </p>
            ))}
          </div>
        )}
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
