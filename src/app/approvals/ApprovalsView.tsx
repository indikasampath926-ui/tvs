'use client';

import { useState } from 'react';
import { Check, Clock, ShieldCheck, Undo2, X } from 'lucide-react';
import { approveChangeRequest, cancelChangeRequest, rejectChangeRequest, setApprovalModule } from '@/actions/approvals';
import { Badge, btn, cardCls, inputCls, useAction } from '@/components/ui';
import { APPROVAL_MODULES, type ChangeRequest, type ChangeRequestStatus } from '@/lib/approval-actions';
import { MODULES } from '@/lib/permissions';
import { InfoTip } from '@/components/InfoTip';

const sectionLabel = (key: string) => MODULES.find((m) => m.key === key)?.label.replace(/ \(.*\)$/, '') ?? key;

const STATUS_CLS: Record<ChangeRequestStatus, string> = {
  Pending: 'border-amber-200 bg-amber-50 text-amber-800',
  Approved: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Rejected: 'border-rose-200 bg-rose-50 text-rose-700',
  Cancelled: 'border-slate-200 bg-slate-50 text-slate-500',
};

export function ApprovalsView({
  isAdmin,
  userId,
  requests,
  settings,
}: {
  isAdmin: boolean;
  userId: number;
  requests: ChangeRequest[];
  settings: Record<string, boolean> | null;
}) {
  const pending = requests.filter((r) => r.status === 'Pending');
  const history = requests.filter((r) => r.status !== 'Pending');
  const [tab, setTab] = useState<'pending' | 'history'>('pending');

  return (
    <div className="space-y-4">
      <div className={`${cardCls} p-4`}>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-blue-600" /> {isAdmin ? 'Changes waiting for your approval' : 'My changes waiting for approval'}
          <InfoTip>
          {isAdmin
            ? 'When a Manager, Cashier or Mechanic edits or deletes a record in a section below that needs approval, the change is held here. Approve saves it exactly as they entered it (with the usual checks); Reject drops it. Your own changes always apply at once.'
            : 'Edits and deletes in some sections wait for an Admin. They are listed here until an Admin approves (then they are saved) or rejects them. You can cancel a request that is still waiting.'}
          </InfoTip>
        </h2>
      </div>

      {isAdmin && settings && <SectionSwitches settings={settings} />}

      <div className="flex gap-2">
        {(
          [
            ['pending', `Waiting (${pending.length})`],
            ['history', `Reviewed (${history.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${tab === k ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {(tab === 'pending' ? pending : history).length === 0 ? (
        <div className={`${cardCls} p-8 text-center text-sm text-slate-400`}>{tab === 'pending' ? 'Nothing is waiting for approval.' : 'No reviewed changes yet.'}</div>
      ) : (
        <div className="space-y-3">
          {(tab === 'pending' ? pending : history).map((r) => (
            <RequestCard key={r.id} r={r} isAdmin={isAdmin} mine={r.requestedById === userId} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Admin: per section, whether Staff edits wait for approval. */
function SectionSwitches({ settings }: { settings: Record<string, boolean> }) {
  const { pending, run } = useAction();
  return (
    <div className={`${cardCls} p-4`}>
      <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
        Sections that need approval
        <InfoTip>Adding new records (job cards, invoices, sales, payments) is never held — only edits and deletes.</InfoTip>
      </h3>
      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {APPROVAL_MODULES.map((m) => {
          const on = settings[m] ?? false;
          return (
            <label
              key={m}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${on ? 'border-blue-200 bg-blue-50/60' : 'border-slate-200 bg-white'}`}
            >
              <span className="font-medium text-slate-700">{sectionLabel(m)}</span>
              <input type="checkbox" checked={on} disabled={pending} onChange={(e) => run(() => setApprovalModule(m, e.target.checked))} className="h-4 w-4 rounded" />
            </label>
          );
        })}
      </div>
    </div>
  );
}

function RequestCard({ r, isAdmin, mine }: { r: ChangeRequest; isAdmin: boolean; mine: boolean }) {
  const { pending, run } = useAction();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  return (
    <div className={`${cardCls} p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-slate-400">#{r.id}</span>
            <span className="text-sm font-semibold text-slate-900">{r.label}</span>
            <Badge cls={r.kind === 'delete' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-blue-200 bg-blue-50 text-blue-700'}>
              {r.kind === 'delete' ? 'Delete' : 'Edit'}
            </Badge>
            <Badge cls={STATUS_CLS[r.status]}>{r.status}</Badge>
          </div>
          {r.subject && <p className="mt-0.5 text-sm text-slate-700">{r.subject}</p>}
          <p className="mt-0.5 text-xs text-slate-500">
            {sectionLabel(r.module)} • asked by <strong className="text-slate-700">{r.requestedBy}</strong> on {r.requestedAt.slice(0, 16)}
            {r.reviewedBy && (
              <>
                {' '}
                • {r.status.toLowerCase()} by <strong className="text-slate-700">{r.reviewedBy}</strong> {r.reviewedAt?.slice(0, 16)}
              </>
            )}
          </p>
        </div>
        {r.status === 'Pending' && (
          <div className="flex flex-wrap gap-2">
            {isAdmin && (
              <>
                <button onClick={() => run(() => approveChangeRequest(r.id))} disabled={pending} className={btn('success', 'sm')}>
                  <Check className="h-3.5 w-3.5" /> Approve
                </button>
                <button onClick={() => setRejecting((v) => !v)} disabled={pending} className={btn('secondary', 'sm')}>
                  <X className="h-3.5 w-3.5" /> Reject
                </button>
              </>
            )}
            {!isAdmin && mine && (
              <button
                onClick={() => confirm(`Cancel request #${r.id}? Nothing will be changed.`) && run(() => cancelChangeRequest(r.id))}
                disabled={pending}
                className={btn('secondary', 'sm')}
              >
                <Undo2 className="h-3.5 w-3.5" /> Cancel request
              </button>
            )}
            {!isAdmin && (
              <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                <Clock className="h-3.5 w-3.5" /> Waiting for an Admin
              </span>
            )}
          </div>
        )}
      </div>

      {rejecting && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} placeholder="Reason (optional, shown to them)" className={`${inputCls} max-w-md flex-1 py-1.5 text-xs`} />
          <button onClick={() => run(() => rejectChangeRequest(r.id, note), () => setRejecting(false))} disabled={pending} className={btn('danger', 'sm')}>
            Reject change
          </button>
        </div>
      )}

      {/* The values they entered */}
      <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs">
        <p className="mb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">{r.kind === 'delete' ? 'Record to delete' : 'Values entered'}</p>
        <Values args={r.args} />
      </div>

      {r.lastError && r.status === 'Pending' && <p className="mt-2 text-xs text-rose-700">Last approval attempt failed: {r.lastError}</p>}
      {r.reviewNote && <p className="mt-2 text-xs text-slate-600">Reason: {r.reviewNote}</p>}
      {r.resultMessage && r.status === 'Approved' && <p className="mt-2 text-xs text-emerald-700">Saved: {r.resultMessage}</p>}
    </div>
  );
}

/** Field names → readable labels ("sellingPrice" → "Selling price"). */
const humanize = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()).replace(/\bId\b/, 'ID');

/** The arguments the action was called with, as a readable list (ids, then each field of an object). */
function Values({ args }: { args: unknown[] }) {
  if (!args.length) return <span className="text-slate-400">—</span>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
      {args.map((a, i) =>
        a && typeof a === 'object' && !Array.isArray(a) ? (
          Object.entries(a as Record<string, unknown>).map(([k, v]) => <Row key={`${i}-${k}`} k={humanize(k)} v={v} />)
        ) : (
          <Row key={i} k={i === 0 && typeof a === 'number' ? 'Record ID' : `Value ${i + 1}`} v={a} />
        ),
      )}
    </dl>
  );
}

function Row({ k, v }: { k: string; v: unknown }) {
  return (
    <>
      <dt className="text-slate-500">{k}</dt>
      <dd className="min-w-0 font-medium break-words text-slate-800">
        <Cell v={v} />
      </dd>
    </>
  );
}

function Cell({ v, depth = 0 }: { v: unknown; depth?: number }) {
  if (v === null || v === undefined || v === '') return <span className="text-slate-400">—</span>;
  if (typeof v === 'boolean') return <>{v ? 'Yes' : 'No'}</>;
  if (Array.isArray(v)) {
    if (!v.length) return <span className="text-slate-400">none</span>;
    if (depth > 0) return <>{v.length} item(s)</>;
    return (
      <ul className="space-y-0.5">
        {v.slice(0, 30).map((x, i) => (
          <li key={i} className="text-slate-700">
            • <Cell v={x} depth={depth + 1} />
          </li>
        ))}
        {v.length > 30 && <li className="text-slate-400">… {v.length - 30} more</li>}
      </ul>
    );
  }
  if (typeof v === 'object')
    return (
      <>
        {Object.entries(v as Record<string, unknown>)
          .filter(([, x]) => x !== null && x !== undefined && x !== '')
          .map(([k, x]) => `${humanize(k)}: ${typeof x === 'object' ? JSON.stringify(x) : String(x)}`)
          .join(' · ')}
      </>
    );
  return <>{String(v)}</>;
}
