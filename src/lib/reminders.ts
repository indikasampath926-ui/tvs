import { execute, logActivity, query, type Db } from './db';

/**
 * The bike came in for service (a job card was opened), so its pending service reminders are fulfilled —
 * even if their date hasn't arrived yet. Marks them Done and notes which job card did it.
 */
export async function completeBikeReminders(conn: Db, bikeId: number, jobNumber: string, plate: string) {
  const res = await execute(
    `UPDATE service_reminders
     SET status = 'Done', done_at = NOW(),
         note = CONCAT_WS(' — ', NULLIF(note, ''), ?)
     WHERE bike_id = ? AND status = 'Pending'`,
    [`Serviced on ${jobNumber}`, bikeId],
    conn,
  );
  if (res.affectedRows > 0) {
    await logActivity(
      conn,
      'Reminders',
      `Auto-completed ${res.affectedRows} service reminder${res.affectedRows === 1 ? '' : 's'} for ${plate} (${jobNumber} opened)`,
    );
  }
}

/** Reminder note as the invoice form writes it: "Full Service, Oil Change — next service at 14,000 km". */
export function reminderNote(services: string, invoiceNumber: string, nextServiceKm: number | null) {
  return `${services || `Set on ${invoiceNumber}`}${nextServiceKm ? ` — next service at ${nextServiceKm.toLocaleString()} km` : ''}`;
}

/** Services part of a note written by reminderNote ('' when it was only "Set on INV-…"). */
export function servicesFromNote(note: string | null): string[] {
  const head = (note ?? '').split(' — ')[0].trim();
  return !head || head.startsWith('Set on ')
    ? []
    : head
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

/**
 * The pending reminder an invoice set. Older reminders (before invoice_id) are matched by bike and time of issue, then linked.
 */
export async function findInvoiceReminder(conn: Db, invoiceId: number) {
  const [linked] = await query<{ id: number; date: string; note: string | null }>(
    `SELECT id, DATE_FORMAT(reminder_date, '%Y-%m-%d') AS date, note FROM service_reminders WHERE invoice_id = ? AND status = 'Pending' ORDER BY id DESC LIMIT 1`,
    [invoiceId],
    conn,
  );
  if (linked) return linked;
  const [old] = await query<{ id: number; date: string; note: string | null }>(
    `SELECT r.id, DATE_FORMAT(r.reminder_date, '%Y-%m-%d') AS date, r.note
     FROM service_reminders r JOIN invoices i ON i.id = ? AND i.bike_id = r.bike_id
     WHERE r.invoice_id IS NULL AND r.status = 'Pending' AND ABS(TIMESTAMPDIFF(SECOND, r.created_at, i.created_at)) <= 300
     ORDER BY r.id DESC LIMIT 1`,
    [invoiceId],
    conn,
  );
  if (old) await execute('UPDATE service_reminders SET invoice_id = ? WHERE id = ?', [invoiceId, old.id], conn);
  return old ?? null;
}

/** Set (or with no date, remove) the next-service reminder an invoice made for a bike. */
export async function saveInvoiceReminder(conn: Db, invoiceId: number, bikeId: number, date: string | null, note: string) {
  const cur = await findInvoiceReminder(conn, invoiceId);
  if (!date) {
    if (cur) await execute('DELETE FROM service_reminders WHERE id = ?', [cur.id], conn);
    return;
  }
  if (cur) await execute('UPDATE service_reminders SET reminder_date = ?, note = ? WHERE id = ?', [date, note, cur.id], conn);
  else await execute('INSERT INTO service_reminders (bike_id, invoice_id, reminder_date, note) VALUES (?, ?, ?, ?)', [bikeId, invoiceId, date, note], conn);
}
