'use server';

import { getSessionUser } from '@/lib/session';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, id, runAction, text } from '@/lib/action-utils';
import { approvalRun } from '@/lib/approval-context';
import { APPROVAL_MODULES, isApprovalKey, type ApprovalKey } from '@/lib/approval-actions';
import { MODULES, type ModuleKey } from '@/lib/permissions';
import type { ActionResult } from '@/lib/types';
import * as allowances from './allowances';
import * as attendance from './attendance';
import * as bankCategories from './bank-categories';
import * as bank from './bank';
import * as bikeModels from './bike-models';
import * as billing from './billing';
import * as cashCategories from './cash-categories';
import * as completedJob from './completed-job';
import * as customers from './customers';
import * as expenses from './expenses';
import * as inventory from './inventory';
import * as jobs from './jobs';
import * as partsIncentive from './parts-incentive';
import * as payroll from './payroll';
import * as purchases from './purchases';
import * as quotations from './quotations';
import * as reminders from './reminders';
import * as serviceCategories from './service-categories';
import * as suppliers from './suppliers';
import * as warrantyStock from './warranty-stock';
import * as warrantyClaims from './warranty-claims';

/** The action behind each key — run again, with the same arguments, when an Admin approves. */
const FILES: Record<string, Record<string, unknown>> = {
  allowances,
  attendance,
  'bank-categories': bankCategories,
  bank,
  'bike-models': bikeModels,
  billing,
  'cash-categories': cashCategories,
  'completed-job': completedJob,
  customers,
  expenses,
  inventory,
  jobs,
  'parts-incentive': partsIncentive,
  payroll,
  purchases,
  quotations,
  reminders,
  'service-categories': serviceCategories,
  suppliers,
  'warranty-stock': warrantyStock,
  'warranty-claims': warrantyClaims,
};

function actionFor(key: ApprovalKey): (...args: unknown[]) => Promise<ActionResult> {
  const [file, fn] = key.split('.');
  const f = FILES[file]?.[fn];
  if (typeof f !== 'function') throw new UserError(`This kind of change (${key}) can no longer be applied.`);
  return f as (...args: unknown[]) => Promise<ActionResult>;
}

async function requireAdmin() {
  const user = await getSessionUser();
  if (!user) throw new UserError('Your session has ended — please sign in again.');
  if (user.role !== 'Admin') throw new UserError('Only an Admin can review changes.');
  return user;
}

type RequestRow = { id: number; actionKey: string; label: string; subject: string | null; args: unknown; status: string; requestedById: number; requestedBy: string };
async function loadRequest(requestId: number) {
  const [r] = await query<RequestRow>(
    `SELECT id, action_key AS actionKey, label, subject, args, status, requested_by_id AS requestedById, requested_by_name AS requestedBy
     FROM change_requests WHERE id = ?`,
    [id(requestId, 'Request')],
  );
  if (!r) throw new UserError('Change request not found.');
  return r;
}
const describe = (r: RequestRow) => `#${r.id} ${r.label}${r.subject ? ` — ${r.subject}` : ''}`;

/** Admin: apply a held change — the original save runs now, with all its usual checks. If it fails, the request stays pending. */
export async function approveChangeRequest(requestId: number) {
  return runAction(async () => {
    const admin = await requireAdmin();
    const r = await loadRequest(requestId);
    if (r.status !== 'Pending') throw new UserError(`Request #${r.id} is already ${r.status.toLowerCase()}.`);
    if (!isApprovalKey(r.actionKey)) throw new UserError(`This kind of change (${r.actionKey}) can no longer be applied.`);
    // Claim it, so two Admins approving at once apply it only once.
    const claim = await execute("UPDATE change_requests SET status = 'Approved', reviewed_by_name = ?, reviewed_at = NOW() WHERE id = ? AND status = 'Pending'", [
      admin.name,
      r.id,
    ]);
    if (claim.affectedRows !== 1) throw new UserError(`Request #${r.id} was just reviewed by someone else.`);

    const args = (typeof r.args === 'string' ? JSON.parse(r.args) : r.args) as unknown[];
    let res: ActionResult;
    try {
      res = await approvalRun.run({ requestId: r.id, requestedBy: r.requestedBy, approvedBy: admin.name }, () => actionFor(r.actionKey as ApprovalKey)(...(Array.isArray(args) ? args : [])));
    } catch (e) {
      res = { ok: false, error: e instanceof Error ? e.message : 'The change could not be applied.' };
    }
    if (!res.ok) {
      // Back to pending, with the reason — fix the record (or reject the request) and try again.
      await execute("UPDATE change_requests SET status = 'Pending', reviewed_by_name = NULL, reviewed_at = NULL, last_error = ? WHERE id = ?", [res.error.slice(0, 500), r.id]);
      throw new UserError(`Could not apply ${describe(r)}: ${res.error}`);
    }
    await execute('UPDATE change_requests SET result_message = ?, last_error = NULL WHERE id = ?', [res.message.slice(0, 500), r.id]);
    await logActivity(undefined, 'Approvals', `Approved change request ${describe(r)} from ${r.requestedBy}`);
    return `Approved and saved: ${res.message}`;
  });
}

/** Admin: turn a held change down — nothing is saved. */
export async function rejectChangeRequest(requestId: number, note?: string) {
  return runAction(async () => {
    const admin = await requireAdmin();
    const r = await loadRequest(requestId);
    const why = text(note ?? '', 'Reason', { max: 255 }) || null;
    const res = await execute(
      "UPDATE change_requests SET status = 'Rejected', reviewed_by_name = ?, reviewed_at = NOW(), review_note = ? WHERE id = ? AND status = 'Pending'",
      [admin.name, why, r.id],
    );
    if (res.affectedRows !== 1) throw new UserError(`Request #${r.id} is already ${r.status.toLowerCase()}.`);
    await logActivity(undefined, 'Approvals', `Rejected change request ${describe(r)} from ${r.requestedBy}${why ? ` (${why})` : ''}`);
    return `Rejected ${describe(r)} — nothing was changed`;
  });
}

/** The person who asked (or an Admin): withdraw a request that is still pending. */
export async function cancelChangeRequest(requestId: number) {
  return runAction(async () => {
    const user = await getSessionUser();
    if (!user) throw new UserError('Your session has ended — please sign in again.');
    const r = await loadRequest(requestId);
    if (r.requestedById !== user.id && user.role !== 'Admin') throw new UserError('You can only cancel your own requests.');
    const res = await execute("UPDATE change_requests SET status = 'Cancelled', reviewed_by_name = ?, reviewed_at = NOW() WHERE id = ? AND status = 'Pending'", [
      user.name,
      r.id,
    ]);
    if (res.affectedRows !== 1) throw new UserError(`Request #${r.id} is already ${r.status.toLowerCase()}.`);
    await logActivity(undefined, 'Approvals', `Cancelled change request ${describe(r)}`);
    return `Cancelled ${describe(r)}`;
  });
}

/** Admin: whether Staff edits in a section wait for approval. */
export async function setApprovalModule(module: string, enabled: boolean) {
  return runAction(async () => {
    await requireAdmin();
    if (!APPROVAL_MODULES.includes(module as ModuleKey)) throw new UserError('Unknown section.');
    await execute(
      'INSERT INTO approval_settings (module_key, enabled) VALUES (?, ?) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)',
      [module, enabled ? 1 : 0],
    );
    const label = MODULES.find((m) => m.key === module)?.label.replace(/ \(.*\)$/, '') ?? module;
    await logActivity(undefined, 'Approvals', `${enabled ? 'Turned on' : 'Turned off'} approval for ${label}`);
    return enabled ? `${label}: Staff edits and deletes now wait for an Admin's approval` : `${label}: Staff edits and deletes now apply immediately`;
  });
}
