import { execute, logActivity, type Db } from './db';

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
    await logActivity(conn, 'Reminders', `Auto-completed ${res.affectedRows} service reminder${res.affectedRows === 1 ? '' : 's'} for ${plate} (${jobNumber} opened)`);
  }
}
