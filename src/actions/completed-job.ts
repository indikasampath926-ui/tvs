'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, query, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, num, runAction, text } from '@/lib/action-utils';
import { findInvoiceReminder, reminderNote, saveInvoiceReminder, servicesFromNote } from '@/lib/reminders';
import { holdForApproval } from '@/lib/approvals';

export interface CompletedJobReminder {
  /** Pending reminder date (YYYY-MM-DD), or null when none is set. */
  date: string | null;
  services: string[];
  nextServiceKm: number | null;
}

async function jobInvoice(jobId: number, conn?: Parameters<typeof query>[2]) {
  const [inv] = await query<{ id: number; num: string; bikeId: number | null; km: number | null; jobNum: string }>(
    `SELECT i.id, i.invoice_number AS num, i.bike_id AS bikeId, i.next_service_km AS km, j.job_number AS jobNum
     FROM invoices i JOIN job_cards j ON j.id = i.job_card_id WHERE i.job_card_id = ?`,
    [id(jobId, 'Job card')],
    conn,
  );
  if (!inv) throw new UserError('This job card has no invoice.');
  return inv;
}

/** The next-service reminder and km set on a completed job's invoice (editable after the job is Completed). */
export async function getCompletedJobReminder(jobId: number): Promise<CompletedJobReminder> {
  await requirePermission('jobs', 'view');
  const inv = await jobInvoice(jobId);
  const r = await withTransaction((conn) => findInvoiceReminder(conn, inv.id));
  return { date: r?.date ?? null, services: servicesFromNote(r?.note ?? null), nextServiceKm: inv.km === null ? null : Number(inv.km) };
}

/** Change (or remove, with no date) the next-service reminder and next-service km of a completed job's invoice. Nothing else changes. */
export async function saveCompletedJobReminder(
  jobId: number,
  input: { reminderDate?: string | null; services?: string; nextServiceKm?: number | string | null },
) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('completed-job.saveCompletedJobReminder', [jobId, input]);
    if (held) return held;
    const date = input.reminderDate ? dateStr(input.reminderDate, 'Next service date') : null;
    const km = input.nextServiceKm ? num(input.nextServiceKm, 'Next service km', { min: 1, int: true }) : null;
    const services = text(input.services, 'Next service types', { max: 200 });
    return withTransaction(async (conn) => {
      const inv = await jobInvoice(jobId, conn);
      if (date && !inv.bikeId) throw new UserError('This invoice has no motorcycle to remind about.');
      await execute('UPDATE invoices SET next_service_km = ? WHERE id = ?', [km, inv.id], conn);
      await saveInvoiceReminder(conn, inv.id, inv.bikeId ?? 0, date, reminderNote(services, inv.num, km));
      const what = date ? `next service reminder set to ${date}` : 'next service reminder removed';
      await logActivity(conn, 'Reminders', `${inv.num} (${inv.jobNum}): ${what}${km ? `, next service at ${km.toLocaleString()} km` : ''}`);
      return `${inv.num}: ${what}`;
    });
  });
}
