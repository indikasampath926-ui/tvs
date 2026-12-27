'use client';

import { useEffect, useMemo, useState } from 'react';
import { BellPlus, Check, Pencil, Phone, Plus, RotateCcw, Search, Share2, Trash2, Wrench } from 'lucide-react';
import Link from 'next/link';
import { addServiceReminder, deleteReminder, markReminderDone, reopenReminder, rescheduleReminder, updateReminderDetails } from '@/actions/reminders';
import { SearchSelect } from '@/components/SearchSelect';
import { Badge, EmptyRow, Modal, ModalFooter, Plate, btn, cardCls, inputCls, labelCls, theadRowCls, useAction } from '@/components/ui';
import { isoDate } from '@/lib/format';
import type { Bike, ServiceCategory, ServiceReminder } from '@/lib/types';
import { RegisterForm } from '@/app/customers/CustomersView';
import { ServiceTypeSelect } from '@/components/ServiceTypeSelect';
import { useBusiness } from '@/components/BusinessProfile';
import { businessContactLine, type BusinessProfile } from '@/lib/business';
import { useCan } from '@/components/Permissions';

type Filter = 'due' | 'upcoming' | 'done' | 'all';

/** The reminder as a WhatsApp message: service date, bike, then the note and details. */
function reminderMessage(r: ServiceReminder, biz: BusinessProfile): string {
  return [
    `*${biz.name}*`,
    `Dear ${r.customerName || 'Customer'},`,
    '',
    `🔧 Service reminder for your bike *${r.plateNumber}*${r.makeModel ? ` (${r.makeModel})` : ''}`,
    `📅 Service date: *${r.reminderDate}*`,
    ...(r.note ? ['', `Note: ${r.note}`] : []),
    ...(r.details ? ['', r.details] : []),
    '',
    businessContactLine(biz),
  ].join('\n');
}

/** Opens the device's Share menu (WhatsApp, SMS, Viber, email…); where there is none, copies the message instead. */
async function shareReminder(r: ServiceReminder, biz: BusinessProfile) {
  const text = reminderMessage(r, biz);
  if (navigator.share) {
    try {
      await navigator.share({ title: `Service reminder — ${r.plateNumber}`, text });
    } catch {
      // Share menu closed without sending.
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    alert('This browser has no Share menu, so the message was copied.\n\nPaste it into WhatsApp, SMS or any app.');
  } catch {
    prompt('Copy this message:', text);
  }
}

/** Overdue / Today / In N days / Done — for the badge on each row. */
function whenBadge(r: ServiceReminder, today: string) {
  if (r.status === 'Done') return { text: 'Done', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
  if (r.reminderDate < today) {
    const days = Math.round((Date.parse(today) - Date.parse(r.reminderDate)) / 86_400_000);
    return { text: `Overdue ${days}d`, cls: 'border-rose-200 bg-rose-50 text-rose-700' };
  }
  if (r.reminderDate === today) return { text: 'Today', cls: 'border-amber-200 bg-amber-50 text-amber-800' };
  const days = Math.round((Date.parse(r.reminderDate) - Date.parse(today)) / 86_400_000);
  return { text: `In ${days} day${days === 1 ? '' : 's'}`, cls: 'border-slate-200 bg-slate-50 text-slate-600' };
}

export function RemindersView({ reminders, bikes, serviceCategories }: { reminders: ServiceReminder[]; bikes: Bike[]; serviceCategories: ServiceCategory[] }) {
  const today = isoDate();
  const biz = useBusiness();
  const [filter, setFilter] = useState<Filter>('due');
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [moveId, setMoveId] = useState<number | null>(null);
  const [moveDate, setMoveDate] = useState('');
  // Details being added / edited (one reminder at a time).
  const [detailsId, setDetailsId] = useState<number | null>(null);
  const [detailsText, setDetailsText] = useState('');
  const { pending, run } = useAction();
  const can = useCan();

  const counts = useMemo(
    () => ({
      due: reminders.filter((r) => r.status === 'Pending' && r.reminderDate <= today).length,
      upcoming: reminders.filter((r) => r.status === 'Pending' && r.reminderDate > today).length,
      done: reminders.filter((r) => r.status === 'Done').length,
      all: reminders.length,
    }),
    [reminders, today],
  );

  const shown = useMemo(() => {
    const byFilter = reminders.filter((r) =>
      filter === 'due'
        ? r.status === 'Pending' && r.reminderDate <= today
        : filter === 'upcoming'
          ? r.status === 'Pending' && r.reminderDate > today
          : filter === 'done'
            ? r.status === 'Done'
            : true,
    );
    const s = q.trim().toLowerCase();
    return s ? byFilter.filter((r) => [r.plateNumber, r.makeModel, r.customerName, r.customerPhone].some((v) => v.toLowerCase().includes(s))) : byFilter;
  }, [reminders, filter, q, today]);

  const tabs: { key: Filter; label: string; cls: string }[] = [
    { key: 'due', label: 'Due & Overdue', cls: 'bg-rose-600 text-white' },
    { key: 'upcoming', label: 'Upcoming', cls: 'bg-blue-600 text-white' },
    { key: 'done', label: 'Done', cls: 'bg-emerald-600 text-white' },
    { key: 'all', label: 'All', cls: 'bg-slate-900 text-white' },
  ];

  return (
    <>
      <div className={`${cardCls} flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center`}>
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setFilter(t.key)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                filter === t.key ? t.cls : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {t.label} ({counts[t.key]})
            </button>
          ))}
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Plate, customer, phone…" className={`${inputCls} w-56 py-1.5 pl-8 text-xs`} />
          </div>
        </div>
        {can('reminders', 'add') && (
          <button onClick={() => setAddOpen(true)} className={`${btn('primary')} self-start lg:self-auto`}>
            <BellPlus className="h-4 w-4" /> Add Reminder
          </button>
        )}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={theadRowCls}>
                <th className="px-4 py-3">Service Date</th>
                <th className="px-4 py-3">Bike</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Note</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {shown.length === 0 && <EmptyRow colSpan={6}>{filter === 'due' ? 'No service reminders due today. 🎉' : 'No reminders here.'}</EmptyRow>}
              {shown.map((r) => {
                const badge = whenBadge(r, today);
                return (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      {moveId === r.id ? (
                        <div className="flex items-center gap-1">
                          <input type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} className={`${inputCls} w-40 py-1 text-xs`} />
                          <button
                            disabled={pending || !moveDate}
                            onClick={() =>
                              run(
                                () => rescheduleReminder(r.id, moveDate),
                                () => setMoveId(null),
                              )
                            }
                            className={btn('primary', 'sm')}
                          >
                            Save
                          </button>
                          <button onClick={() => setMoveId(null)} className={btn('secondary', 'sm')}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          title="Change the date"
                          disabled={!can('reminders', 'edit')}
                          onClick={() => {
                            setMoveId(r.id);
                            setMoveDate(r.reminderDate);
                          }}
                          className="text-left"
                        >
                          <div className="font-semibold text-slate-900 underline-offset-2 hover:underline">{r.reminderDate}</div>
                          <Badge cls={badge.cls}>{badge.text}</Badge>
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Plate>{r.plateNumber}</Plate>
                        <span className="text-xs text-slate-500">{r.makeModel}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">Last odometer: {r.mileage.toLocaleString()} km</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{r.customerName}</div>
                      {r.customerPhone && (
                        <a href={`tel:${r.customerPhone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline">
                          <Phone className="h-3 w-3" /> {r.customerPhone}
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{r.note || '—'}</td>
                    <td className="min-w-[200px] px-4 py-3 text-xs">
                      {detailsId === r.id ? (
                        <div className="space-y-1.5">
                          <textarea
                            autoFocus
                            rows={2}
                            maxLength={2000}
                            value={detailsText}
                            onChange={(e) => setDetailsText(e.target.value)}
                            onKeyDown={(e) => e.key === 'Escape' && setDetailsId(null)}
                            placeholder="e.g. Called customer — coming on Friday"
                            className={`${inputCls} py-1.5 text-xs`}
                          />
                          <div className="flex gap-1">
                            <button
                              disabled={pending}
                              onClick={() =>
                                run(
                                  () => updateReminderDetails(r.id, detailsText),
                                  () => setDetailsId(null),
                                )
                              }
                              className={btn('primary', 'sm')}
                            >
                              Save
                            </button>
                            <button onClick={() => setDetailsId(null)} className={btn('secondary', 'sm')}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : r.details ? (
                        <div className="flex items-start gap-1.5">
                          <span className="whitespace-pre-line text-slate-700">{r.details}</span>
                          {can('reminders', 'edit') && (
                            <button
                              title="Edit details"
                              onClick={() => {
                                setDetailsId(r.id);
                                setDetailsText(r.details ?? '');
                              }}
                              className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-blue-600"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ) : (
                        can('reminders', 'edit') && (
                          <button
                            onClick={() => {
                              setDetailsId(r.id);
                              setDetailsText('');
                            }}
                            className="font-medium text-blue-600 hover:underline"
                          >
                            + Add details
                          </button>
                        )
                      )}
                    </td>
                    <td className="space-x-1.5 px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        title="Share the reminder (WhatsApp, SMS, Viber…)"
                        onClick={() => shareReminder(r, biz)}
                        className={btn('secondary', 'sm')}
                      >
                        <Share2 className="h-3.5 w-3.5" /> Share
                      </button>
                      {r.status === 'Pending' ? (
                        <>
                          {can('jobs', 'add') && (
                            <Link
                              href={`/job-cards?new=1&customer=${r.customerId}&bike=${r.bikeId}`}
                              title="Open a job card for this bike"
                              className={btn('secondary', 'sm')}
                            >
                              <Wrench className="h-3.5 w-3.5" /> Job Card
                            </Link>
                          )}
                          {can('reminders', 'edit') && (
                            <button disabled={pending} onClick={() => run(() => markReminderDone(r.id))} className={btn('success', 'sm')}>
                              <Check className="h-3.5 w-3.5" /> Done
                            </button>
                          )}
                        </>
                      ) : (
                        can('reminders', 'edit') && (
                          <button disabled={pending} onClick={() => run(() => reopenReminder(r.id))} className={btn('secondary', 'sm')}>
                            <RotateCcw className="h-3.5 w-3.5" /> Reopen
                          </button>
                        )
                      )}
                      {can('reminders', 'delete') && (
                        <button
                          title="Delete reminder"
                          disabled={pending}
                          onClick={() => confirm(`Delete the reminder for ${r.plateNumber} on ${r.reminderDate}?`) && run(() => deleteReminder(r.id))}
                          className="rounded-lg p-1.5 align-middle text-rose-500 hover:bg-rose-50"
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

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Service Reminder" size="max-w-md">
        {addOpen && <AddReminderForm bikes={bikes} serviceCategories={serviceCategories} onClose={() => setAddOpen(false)} />}
      </Modal>
    </>
  );
}

function AddReminderForm({ bikes, serviceCategories, onClose }: { bikes: Bike[]; serviceCategories: ServiceCategory[]; onClose: () => void }) {
  const [bikeId, setBikeId] = useState(0);
  const [registerOpen, setRegisterOpen] = useState(false);
  // Plate of a bike just registered with "New Bike" — selected as soon as it appears in the list.
  const [newPlate, setNewPlate] = useState('');
  useEffect(() => {
    if (!newPlate) return;
    const b = bikes.find((x) => x.plateNumber === newPlate);
    if (b) {
      setBikeId(b.id);
      setNewPlate('');
    }
  }, [bikes, newPlate]);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const toggleType = (name: string) => setTypes((t) => (t.includes(name) ? t.filter((x) => x !== name) : [...t, name]));
  // Saved as the reminder's note: "Full Service, Oil Change — 5,000 km service".
  const fullNote = [types.join(', '), note.trim()].filter(Boolean).join(' — ');
  const { pending, run } = useAction();
  const can = useCan();
  const options = useMemo(
    () => [...bikes].sort((a, b) => a.plateNumber.localeCompare(b.plateNumber)).map((b) => ({ value: b.id, label: b.plateNumber, hint: b.makeModel })),
    [bikes],
  );
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => addServiceReminder(bikeId, date, fullNote), onClose);
        }}
        className="space-y-4 p-6"
      >
        <div>
          <label className={labelCls}>Registration Plate No *</label>
          <div className="flex gap-1.5">
            <div className="min-w-0 flex-1">
              <SearchSelect
                options={options}
                value={bikeId}
                onChange={setBikeId}
                placeholder="Select bike number"
                emptyText="No bike with that number — use New Bike"
              />
            </div>
            {can('customers', 'add') && (
              <button type="button" onClick={() => setRegisterOpen(true)} className={`${btn('secondary')} shrink-0`} title="Register a new bike">
                <Plus className="h-4 w-4" /> New Bike
              </button>
            )}
          </div>
        </div>
        <div>
          <label className={labelCls}>Service Date *</label>
          <input required type="date" min={isoDate()} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>
            Service Type <span className="font-normal text-slate-400">(select one or more)</span>
          </label>
          <ServiceTypeSelect options={serviceCategories.map((c) => c.name)} selected={types} onToggle={toggleType} />
        </div>
        <div>
          <label className={labelCls}>Note</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Optional, e.g. 5,000 km service" className={inputCls} />
        </div>
        <ModalFooter onCancel={onClose} submitLabel="Save Reminder" pending={pending} disabled={!bikeId || !date} />
      </form>
      {/* Outside the reminder <form>: the registration form must never submit the reminder. */}
      <Modal open={registerOpen} onClose={() => setRegisterOpen(false)} title="Register New Customer & Motorcycle">
        {registerOpen && <RegisterForm serviceCategories={serviceCategories} onClose={() => setRegisterOpen(false)} onSaved={setNewPlate} />}
      </Modal>
    </>
  );
}
