'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, nextDocNumber, query, withTransaction, type Db } from '@/lib/db';
import { UserError, id, num, runAction, text } from '@/lib/action-utils';
import { holdForApproval } from '@/lib/approvals';
import { isoDate } from '@/lib/format';
import { claimDatesError, claimStatusFor, type ClaimPartInput, type ClaimStatus, type ClaimUpdateInput, type OpenClaimInput } from '@/lib/warranty-stock';

/**
 * Job Cards → Warranty Claims.
 *  - Moving a job card to "Warranty" opens a claim: it captures the Bike No and orders the replacement parts
 *    (rows in Replacement Stock with status "Ordered", linked to the claim, job card and bike).
 *  - Receiving an ordered part routes it into Replacement Stock (see warranty-stock.ts) — never into retail stock.
 *  - The claim's Send / Complete / Return dates drive its status; staff add remarks on how it was resolved.
 */

const MAX_PARTS = 30;
const optionalId = (v: unknown, field: string) => (v === null || v === undefined || v === '' || v === 0 ? null : id(v, field));
const optionalDate = (v: unknown, field: string) => {
  const s = text(v, field);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new UserError(`${field} must be a valid date.`);
  return s;
};

async function cleanParts(parts: ClaimPartInput[] | undefined, db: Db) {
  const list = Array.isArray(parts) ? parts : [];
  if (list.length > MAX_PARTS) throw new UserError(`At most ${MAX_PARTS} replacement parts per order.`);
  const out: { partId: number | null; sku: string; partName: string; qty: number }[] = [];
  for (const [i, p] of list.entries()) {
    const n = `Part ${i + 1}`;
    const partId = optionalId(p?.partId, `${n}: catalog part`);
    let sku = text(p?.sku, `${n}: Part No.`, { max: 40 }).toUpperCase();
    let partName = text(p?.partName, `${n}: name`, { max: 150 });
    if (partId) {
      // The catalog part only supplies the SKU / name; its retail stock is not changed.
      const [c] = await query<{ sku: string; name: string }>('SELECT sku, part_name AS name FROM inventory_parts WHERE id = ?', [partId], db);
      if (!c) throw new UserError(`${n}: not found in the catalog.`);
      sku = sku || c.sku;
      partName = partName || c.name;
    }
    if (!sku && !partName) continue; // an empty line
    if (!sku) throw new UserError(`${n}: Part No. is required.`);
    if (!partName) throw new UserError(`${n}: name is required.`);
    out.push({ partId, sku, partName, qty: num(p?.qty, `${n}: quantity`, { min: 1, max: 10000, int: true }) });
  }
  return out;
}

async function checkSupplier(supplierId: number | null, db?: Db) {
  if (!supplierId) return;
  const [s] = await query('SELECT 1 FROM suppliers WHERE id = ?', [supplierId], db);
  if (!s) throw new UserError('Supplier not found.');
}

/** Order replacement parts for a claim: they wait in Replacement Stock as "Ordered" until received. */
async function orderParts(
  conn: Db,
  claim: { id: number; bikeId: number; jobCardId: number; supplierId: number | null },
  parts: Awaited<ReturnType<typeof cleanParts>>,
  userName: string,
) {
  const refs: string[] = [];
  for (const p of parts) {
    const ref = await nextDocNumber(conn, 'warranty_stock', 'ref_number', 'WR-', 4);
    await execute(
      `INSERT INTO warranty_stock (ref_number, claim_id, bike_id, job_card_id, part_id, sku, part_name, qty, supplier_id, ordered_date, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Ordered', ?)`,
      [ref, claim.id, claim.bikeId, claim.jobCardId, p.partId, p.sku, p.partName, p.qty, claim.supplierId, isoDate(), userName],
      conn,
    );
    refs.push(ref);
  }
  return refs;
}

async function getClaim(claimId: number, db?: Db) {
  const [c] = await query<{
    id: number;
    no: string;
    jobCardId: number;
    jobNumber: string;
    jobStatus: string;
    bikeId: number;
    plate: string;
    supplierId: number | null;
    status: ClaimStatus;
  }>(
    `SELECT wc.id, wc.claim_number AS no, wc.job_card_id AS jobCardId, j.job_number AS jobNumber, j.status AS jobStatus,
            wc.bike_id AS bikeId, wc.plate_number AS plate, wc.supplier_id AS supplierId, wc.status
     FROM warranty_claims wc JOIN job_cards j ON j.id = wc.job_card_id WHERE wc.id = ?`,
    [id(claimId, 'Warranty claim')],
    db,
  );
  if (!c) throw new UserError('Warranty claim not found.');
  return c;
}

/**
 * Job card → "Warranty": captures the Bike No from the job card, opens the claim and orders the replacement parts — all at once.
 * A job card has one claim; while it is still open, more parts are ordered from the claim itself.
 */
export async function openWarrantyClaim(jobId: number, input: OpenClaimInput) {
  return runAction(async () => {
    const user = await requirePermission('jobs', 'edit');
    return withTransaction(async (conn) => {
      const [job] = await query<{ id: number; no: string; status: string; bikeId: number; plate: string; invoiced: number | null }>(
        `SELECT j.id, j.job_number AS no, j.status, j.bike_id AS bikeId, b.plate_number AS plate, i.id AS invoiced
         FROM job_cards j JOIN bikes b ON b.id = j.bike_id LEFT JOIN invoices i ON i.job_card_id = j.id
         WHERE j.id = ? FOR UPDATE`,
        [id(jobId, 'Job card')],
        conn,
      );
      if (!job) throw new UserError('Job card not found.');
      // Same rule as any status change: only an Admin moves a Completed job card.
      if (job.status === 'Completed' && user.role !== 'Admin') throw new UserError(`${job.no} is Completed — only an Admin can change its status.`);
      const [existing] = await query<{ no: string; status: ClaimStatus }>(
        "SELECT claim_number AS no, status FROM warranty_claims WHERE job_card_id = ? AND status NOT IN ('Returned','Rejected') LIMIT 1",
        [job.id],
        conn,
      );
      if (existing) throw new UserError(`${job.no} already has an open warranty claim (${existing.no}) — order more parts from that claim.`);

      const warrantyNo = text(input?.warrantyNo, 'Warranty No.', { max: 60 }) || null;
      const fault = text(input?.fault, 'Fault / complaint', { max: 255 }) || null;
      const supplierId = optionalId(input?.supplierId, 'Supplier');
      await checkSupplier(supplierId, conn);
      const parts = await cleanParts(input?.parts, conn);
      const remark = text(input?.remark, 'Remark', { max: 500 });

      const claimNumber = await nextDocNumber(conn, 'warranty_claims', 'claim_number', 'WC-', 4);
      const res = await execute(
        `INSERT INTO warranty_claims (claim_number, job_card_id, bike_id, plate_number, warranty_no, fault, supplier_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [claimNumber, job.id, job.bikeId, job.plate, warrantyNo, fault, supplierId, user.name],
        conn,
      );
      const claimId = Number((res as { insertId: number }).insertId);
      const refs = await orderParts(conn, { id: claimId, bikeId: job.bikeId, jobCardId: job.id, supplierId }, parts, user.name);
      if (remark) await execute('INSERT INTO warranty_claim_remarks (claim_id, remark, created_by) VALUES (?, ?, ?)', [claimId, remark, user.name], conn);
      await execute("UPDATE job_cards SET status = 'Warranty' WHERE id = ?", [job.id], conn);
      await logActivity(
        conn,
        'Job Cards',
        `${job.no} (${job.plate}) moved to "Warranty": claim ${claimNumber}${warrantyNo ? ` (warranty no. ${warrantyNo})` : ''}${refs.length ? `, ordered ${refs.length} replacement part(s) ${refs.join(', ')}` : ''}`,
      );
      return `${job.no} is now Warranty — claim ${claimNumber} opened${refs.length ? `, ${refs.length} replacement part${refs.length === 1 ? '' : 's'} ordered` : ''}`;
    });
  });
}

/** Edit a claim: warranty no., fault, supplier and the Send / Complete / Return dates (which set its status). */
export async function updateWarrantyClaim(claimId: number, input: ClaimUpdateInput) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('warranty-claims.updateWarrantyClaim', [claimId, input]);
    if (held) return held;
    const c = await getClaim(claimId);
    const dates = {
      sendDate: optionalDate(input?.sendDate, 'Send Date'),
      completeDate: optionalDate(input?.completeDate, 'Complete Date'),
      returnDate: optionalDate(input?.returnDate, 'Return Date'),
    };
    const err = claimDatesError(dates, isoDate());
    if (err) throw new UserError(err);
    const status = claimStatusFor(dates, input?.rejected === true);
    const supplierId = optionalId(input?.supplierId, 'Supplier');
    await checkSupplier(supplierId);
    await execute(
      `UPDATE warranty_claims SET warranty_no = ?, fault = ?, supplier_id = ?, send_date = ?, complete_date = ?, return_date = ?, status = ? WHERE id = ?`,
      [
        text(input?.warrantyNo, 'Warranty No.', { max: 60 }) || null,
        text(input?.fault, 'Fault / complaint', { max: 255 }) || null,
        supplierId,
        dates.sendDate,
        dates.completeDate,
        dates.returnDate,
        status,
        c.id,
      ],
    );
    await logActivity(undefined, 'Job Cards', `Warranty claim ${c.no} (${c.plate}) updated — ${status}`);
    return `${c.no} saved — ${status}`;
  });
}

/** A staff remark on how the claim is being resolved (adding is never held for approval). */
export async function addClaimRemark(claimId: number, remark: string) {
  return runAction(async () => {
    const user = await requirePermission('jobs', 'edit');
    const c = await getClaim(claimId);
    const r = text(remark, 'Remark', { required: true, max: 500 });
    await execute('INSERT INTO warranty_claim_remarks (claim_id, remark, created_by) VALUES (?, ?, ?)', [c.id, r, user.name]);
    await logActivity(undefined, 'Job Cards', `Remark on warranty claim ${c.no}: ${r.slice(0, 80)}`);
    return 'Remark added';
  });
}

/** Order more replacement parts on a claim that is still open. */
export async function addClaimParts(claimId: number, parts: ClaimPartInput[]) {
  return runAction(async () => {
    const user = await requirePermission('jobs', 'edit');
    return withTransaction(async (conn) => {
      const c = await getClaim(claimId, conn);
      if (c.status === 'Returned' || c.status === 'Rejected') throw new UserError(`${c.no} is ${c.status} — open a new claim instead.`);
      const list = await cleanParts(parts, conn);
      if (!list.length) throw new UserError('Add at least one replacement part.');
      const refs = await orderParts(conn, c, list, user.name);
      await logActivity(conn, 'Job Cards', `Warranty claim ${c.no}: ordered ${refs.length} more replacement part(s) ${refs.join(', ')}`);
      return `${refs.length} replacement part${refs.length === 1 ? '' : 's'} ordered on ${c.no}`;
    });
  });
}

/**
 * Delete a claim and its remarks. Parts still on order are cancelled; parts already received stay in Replacement Stock
 * (unlinked from the claim). A job card still in "Warranty" goes back to "In Progress".
 */
export async function deleteWarrantyClaim(claimId: number) {
  return runAction(async () => {
    await requirePermission('jobs', 'delete');
    const held = await holdForApproval('warranty-claims.deleteWarrantyClaim', [claimId]);
    if (held) return held;
    return withTransaction(async (conn) => {
      const c = await getClaim(claimId, conn);
      await execute("DELETE FROM warranty_stock WHERE claim_id = ? AND status = 'Ordered'", [c.id], conn);
      await execute('DELETE FROM warranty_claims WHERE id = ?', [c.id], conn);
      if (c.jobStatus === 'Warranty') await execute("UPDATE job_cards SET status = 'In Progress' WHERE id = ?", [c.jobCardId], conn);
      await logActivity(conn, 'Job Cards', `Deleted warranty claim ${c.no} (${c.jobNumber}, ${c.plate})`);
      return `${c.no} deleted${c.jobStatus === 'Warranty' ? ` — ${c.jobNumber} is back In Progress` : ''}`;
    });
  });
}
