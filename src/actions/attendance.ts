'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, withTransaction } from '@/lib/db';
import { UserError, dateStr, id, oneOf, runAction, text } from '@/lib/action-utils';
import type { AttendanceStatus } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

// Same list as ATTENDANCE_STATUSES in lib/types (kept here so this server action never depends on that value at runtime).
const STATUSES: readonly AttendanceStatus[] = ['Present', 'Half Day', 'Absent', 'Leave'];

export interface AttendanceInput {
  staffId: number;
  /** null = clear the mark for this day. */
  status: AttendanceStatus | null;
  checkIn?: string | null;
  checkOut?: string | null;
  note?: string | null;
}

const timeOrNull = (v: unknown, field: string) => {
  const s = text(v, field, { max: 5 });
  if (!s) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new UserError(`${field} must be a time like 08:30.`);
  return s;
};

/** Save the attendance sheet for one day (adds, updates or clears each staff member's mark). */
export async function saveAttendance(date: string, rows: AttendanceInput[]) {
  return runAction(async () => {
    await requirePermission('attendance', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('attendance.saveAttendance', [date, rows]);
    if (held) return held;
    const day = dateStr(date, 'Date');
    if (!Array.isArray(rows) || rows.length > 200) throw new UserError('Invalid attendance sheet.');
    const clean = rows.map((r) => ({
      staffId: id(r.staffId, 'Staff member'),
      status: r.status ? oneOf(r.status, STATUSES, 'attendance status') : null,
      checkIn: timeOrNull(r.checkIn, 'Check-in time'),
      checkOut: timeOrNull(r.checkOut, 'Check-out time'),
      note: text(r.note, 'Note', { max: 255 }) || null,
    }));

    return withTransaction(async (conn) => {
      let marked = 0;
      for (const r of clean) {
        if (!r.status) {
          await execute('DELETE FROM staff_attendance WHERE staff_id = ? AND att_date = ?', [r.staffId, day], conn);
          continue;
        }
        marked++;
        await execute(
          `INSERT INTO staff_attendance (staff_id, att_date, status, check_in, check_out, note) VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), check_in = VALUES(check_in), check_out = VALUES(check_out), note = VALUES(note)`,
          [r.staffId, day, r.status, r.checkIn, r.checkOut, r.note],
          conn,
        );
      }
      const counts = STATUSES.map((s) => `${clean.filter((r) => r.status === s).length} ${s.toLowerCase()}`).join(', ');
      await logActivity(conn, 'Attendance', `Saved attendance for ${day} (${counts})`);
      return `Attendance saved for ${day} (${marked} marked)`;
    });
  });
}
