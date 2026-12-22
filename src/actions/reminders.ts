'use server';

import { getSessionUser, requirePermission } from '@/lib/session';
import { execute, logActivity, query } from '@/lib/db';
import { UserError, dateStr, id, runAction, text } from '@/lib/action-utils';
import { getServiceReminders } from '@/lib/data';
import type { ServiceReminder } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

/** For the 🔔 in the top bar: pending reminders dated today or earlier. */
export async function listDueReminders(): Promise<ServiceReminder[]> {
  const user = await getSessionUser();
  if (!user || !user.permissions.reminders?.includes('view')) return [];
  return getServiceReminders({ dueOnly: true });
}

async function findReminder(reminderId: number) {
  const [r] = await query<{ id: number; plate: string; date: string; status: string }>(
    `SELECT r.id, b.plate_number AS plate, r.reminder_date AS date, r.status
     FROM service_reminders r JOIN bikes b ON b.id = r.bike_id WHERE r.id = ?`,
    [id(reminderId, 'Reminder')],
  );
  if (!r) throw new UserError('Service reminder not found.');
  return r;
}

/** Set a service reminder for a registered bike. */
export async function addServiceReminder(bikeId: number, date: string, note?: string) {
  return runAction(async () => {
    await requirePermission('reminders', 'add');
    const bid = id(bikeId, 'Motorcycle');
    const [bike] = await query<{ plate: string }>('SELECT plate_number AS plate FROM bikes WHERE id = ?', [bid]);
    if (!bike) throw new UserError('Motorcycle not found.');
    const day = dateStr(date, 'Service reminder date');
    await execute('INSERT INTO service_reminders (bike_id, reminder_date, note) VALUES (?, ?, ?)', [bid, day, text(note, 'Note', { max: 255 }) || null]);
    await logActivity(undefined, 'Reminders', `Set service reminder for ${bike.plate} on ${day}`);
    return `Reminder set for ${bike.plate} on ${day}`;
  });
}

export async function markReminderDone(reminderId: number) {
  return runAction(async () => {
    await requirePermission('reminders', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('reminders.markReminderDone', [reminderId]);
    if (held) return held;
    const r = await findReminder(reminderId);
    await execute(`UPDATE service_reminders SET status = 'Done', done_at = NOW() WHERE id = ?`, [r.id]);
    await logActivity(undefined, 'Reminders', `Marked service reminder for ${r.plate} (${r.date}) as done`);
    return `${r.plate} reminder marked as done`;
  });
}

export async function reopenReminder(reminderId: number) {
  return runAction(async () => {
    await requirePermission('reminders', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('reminders.reopenReminder', [reminderId]);
    if (held) return held;
    const r = await findReminder(reminderId);
    await execute(`UPDATE service_reminders SET status = 'Pending', done_at = NULL WHERE id = ?`, [r.id]);
    await logActivity(undefined, 'Reminders', `Reopened service reminder for ${r.plate} (${r.date})`);
    return `${r.plate} reminder reopened`;
  });
}

export async function rescheduleReminder(reminderId: number, date: string) {
  return runAction(async () => {
    await requirePermission('reminders', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('reminders.rescheduleReminder', [reminderId, date]);
    if (held) return held;
    const r = await findReminder(reminderId);
    const day = dateStr(date, 'Service reminder date');
    await execute(`UPDATE service_reminders SET reminder_date = ?, status = 'Pending', done_at = NULL WHERE id = ?`, [day, r.id]);
    await logActivity(undefined, 'Reminders', `Moved service reminder for ${r.plate} from ${r.date} to ${day}`);
    return `${r.plate} reminder moved to ${day}`;
  });
}

export async function deleteReminder(reminderId: number) {
  return runAction(async () => {
    await requirePermission('reminders', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('reminders.deleteReminder', [reminderId]);
    if (held) return held;
    const r = await findReminder(reminderId);
    await execute('DELETE FROM service_reminders WHERE id = ?', [r.id]);
    await logActivity(undefined, 'Reminders', `Deleted service reminder for ${r.plate} (${r.date})`);
    return `Reminder for ${r.plate} deleted`;
  });
}

/** Add or edit the Details of a reminder (empty clears it). */
export async function updateReminderDetails(reminderId: number, details: string) {
  return runAction(async () => {
    await requirePermission('reminders', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('reminders.updateReminderDetails', [reminderId, details]);
    if (held) return held;
    const r = await findReminder(reminderId);
    const clean = text(details, 'Details', { max: 2000 }) || null;
    await execute('UPDATE service_reminders SET details = ? WHERE id = ?', [clean, r.id]);
    await logActivity(undefined, 'Reminders', `${clean ? 'Updated' : 'Cleared'} details of the ${r.plate} service reminder (${r.date})`);
    return clean ? 'Details saved' : 'Details cleared';
  });
}
