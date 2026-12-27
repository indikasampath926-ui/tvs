'use client';

import { useCallback, useEffect, useTransition, useRef } from 'react';
import { X } from 'lucide-react';
import { useToast } from './Toast';
import type { ActionResult, JobStatus } from '@/lib/types';

// ---------------------------------------------------------------- class helpers

export const inputCls =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500';
export const labelCls = 'mb-1 block text-xs font-medium text-slate-700';
export const cardCls = 'rounded-xl border border-slate-200 bg-white shadow-2xs';
export const thCls = 'px-4 py-3';
export const theadRowCls = 'border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase';

const BTN = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700',
  warning: 'bg-amber-600 text-white hover:bg-amber-700',
  danger: 'bg-rose-600 text-white hover:bg-rose-700',
  dark: 'bg-slate-900 text-white hover:bg-slate-800',
  secondary: 'bg-slate-100 text-slate-700 hover:bg-slate-200',
};

export function btn(variant: keyof typeof BTN = 'primary', size: 'sm' | 'md' = 'md') {
  const sz = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-xs sm:text-sm';
  return `inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${sz} ${BTN[variant]}`;
}

// ---------------------------------------------------------------- server action hook

/** Runs a server action, shows a toast, and calls onSuccess when it worked. */
export function useAction() {
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  const run = useCallback(
    (fn: () => Promise<ActionResult>, onSuccess?: () => void) => {
      startTransition(async () => {
        try {
          const res = await fn();
          if (res.ok) {
            toast(res.message);
            onSuccess?.();
          } else {
            toast(res.error, 'error');
          }
        } catch {
          toast('Request failed. Is the server running?', 'error');
        }
      });
    },
    [toast],
  );

  return { pending, run };
}

// ---------------------------------------------------------------- modal

export function Modal({
  open,
  onClose,
  title,
  children,
  size = 'max-w-2xl',
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  size?: string;
  actions?: React.ReactNode;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // Escape closes only the top-most window (one modal can open another, e.g. credit bills over a new job card).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const all = document.querySelectorAll('[data-modal-overlay]');
      if (all[all.length - 1] === overlayRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      id="modal-overlay"
      data-modal-overlay
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div id="modal-box" className={`my-auto flex max-h-[90vh] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ${size}`}>
        <div className="no-print flex items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <div className="flex items-center gap-2">
            {actions}
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ModalFooter({
  onCancel,
  submitLabel,
  pending,
  disabled,
  variant = 'primary',
  extra,
}: {
  onCancel: () => void;
  submitLabel: string;
  /** Extra button(s) between Cancel and the main button. */
  extra?: React.ReactNode;
  pending?: boolean;
  disabled?: boolean;
  variant?: keyof typeof BTN;
}) {
  return (
    <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
      <button type="button" onClick={onCancel} className={btn('secondary')}>
        Cancel
      </button>
      {extra}
      <button type="submit" disabled={pending || disabled} className={btn(variant)}>
        {pending ? 'Saving…' : submitLabel}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- badges

const JOB_STATUS_CLS: Record<JobStatus, string> = {
  Pending: 'bg-slate-100 text-slate-700 border-slate-200',
  'In Progress': 'bg-blue-50 text-blue-700 border-blue-200',
  'Waiting for Parts': 'bg-amber-50 text-amber-700 border-amber-200',
  Warranty: 'bg-violet-50 text-violet-700 border-violet-200',
  'Ready for Pickup': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Completed: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return <Badge cls={JOB_STATUS_CLS[status]}>{status}</Badge>;
}

export function Badge({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>{children}</span>;
}

export function Plate({ children }: { children: React.ReactNode }) {
  return <span className="rounded border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold whitespace-nowrap text-amber-900">{children}</span>;
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-10 text-center text-xs text-slate-400">
        {children}
      </td>
    </tr>
  );
}

/** Read FormData into a plain object of strings. */
export function formToObject(form: HTMLFormElement): Record<string, string> {
  return Object.fromEntries(Array.from(new FormData(form).entries()).map(([k, v]) => [k, String(v)]));
}
