'use server';

import { getSessionUser, requirePermission } from '@/lib/session';
import { execute, logActivity, nextDocNumber, query, withTransaction, type Db } from '@/lib/db';
import { UserError, dateStr, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { holdForApproval } from '@/lib/approvals';
import { hasPerm } from '@/lib/permissions';
import { isoDate } from '@/lib/format';
import { WARRANTY_STATUSES, type WarrantyItemInput, type WarrantyStatus } from '@/lib/warranty-stock';

/**
 * Spare Parts → Replacement Stock (warranty replacement parts).
 * These rows are their own pool: nothing here reads or writes inventory_parts.stock_qty, so a replacement part can
 * never be sold, put on an invoice or counted in retail stock. Each row is tied to the bike (and claim / job card).
 * Stages: Ordered (by a warranty claim) → In Stock (received) → Fitted (to the claim bike) or Returned (to the supplier).
 */

const optionalId = (v: unknown, field: string) => (v === null || v === undefined || v === '' || v === 0 ? null : id(v, field));

async function clean(input: WarrantyItemInput, opts: { requireReceived: boolean }, db?: Db) {
  const bikeId = id(input?.bikeId, 'Bike');
  const jobCardId = optionalId(input?.jobCardId, 'Job card');
  const partId = optionalId(input?.partId, 'Part');
  const supplierId = optionalId(input?.supplierId, 'Supplier');
  let sku = text(input?.sku, 'Part No. / SKU', { max: 40 }).toUpperCase();
  let partName = text(input?.partName, 'Part name', { max: 150 });

  const [bike] = await query<{ plate: string }>('SELECT plate_number AS plate FROM bikes WHERE id = ?', [bikeId], db);
  if (!bike) throw new UserError('Bike not found.');
  if (jobCardId) {
    const [job] = await query<{ bikeId: number; no: string }>('SELECT bike_id AS bikeId, job_number AS no FROM job_cards WHERE id = ?', [jobCardId], db);
    if (!job) throw new UserError('Job card not found.');
    if (Number(job.bikeId) !== bikeId) throw new UserError(`${job.no} is for another bike — pick a job card of ${bike.plate}.`);
  }
  if (partId) {
    // A catalog part only supplies the SKU / name; its retail stock is not changed.
    const [p] = await query<{ sku: string; name: string }>('SELECT sku, part_name AS name FROM inventory_parts WHERE id = ?', [partId], db);
    if (!p) throw new UserError('Part not found in the catalog.');
    sku = sku || p.sku;
    partName = partName || p.name;
  }
  if (!sku) throw new UserError('Part No. / SKU is required.');
  if (!partName) throw new UserError('Part name is required.');
  if (supplierId) {
    const [s] = await query('SELECT 1 FROM suppliers WHERE id = ?', [supplierId], db);
    if (!s) throw new UserError('Supplier not found.');
  }
  const receivedDate = opts.requireReceived || text(input?.receivedDate, 'Received date') ? dateStr(input?.receivedDate, 'Received date') : null;
  if (receivedDate && receivedDate > isoDate()) throw new UserError('Received date can’t be in the future.');
  return {
    bikeId,
    plate: bike.plate,
    jobCardId,
    partId,
    sku,
    partName,
    qty: num(input?.qty, 'Quantity', { min: 1, max: 10000, int: true }),
    claimNo: text(input?.claimNo, 'Claim No.', { max: 60 }) || null,
    fault: text(input?.fault, 'Fault / complaint', { max: 255 }) || null,
    supplierId,
    receivedDate,
    note: text(input?.note, 'Note', { max: 255 }) || null,
  };
}

async function getItem(itemId: number, db?: Db) {
  const [w] = await query<{
    id: number;
    ref: string;
    status: WarrantyStatus;
    plate: string;
    partName: string;
    claimId: number | null;
    claimNo: string | null;
    orderedDate: string | null;
    receivedDate: string | null;
    invoiceNo: string | null;
  }>(
    `SELECT w.id, w.ref_number AS ref, w.status, b.plate_number AS plate, w.part_name AS partName, w.claim_id AS claimId,
            wc.claim_number AS claimNo, w.ordered_date AS orderedDate, w.received_date AS receivedDate,
            inv.invoice_number AS invoiceNo
     FROM warranty_stock w JOIN bikes b ON b.id = w.bike_id LEFT JOIN warranty_claims wc ON wc.id = w.claim_id
     LEFT JOIN invoices inv ON inv.id = w.invoice_id WHERE w.id = ?`,
    [id(itemId, 'Replacement part')],
    db,
  );
  if (!w) throw new UserError('Replacement part not found.');
  return w;
}

/** A part fitted on an invoice is changed from that invoice (reopen the job card and update the bill). */
function notOnInvoice(w: { ref: string; invoiceNo: string | null }) {
  if (w.invoiceNo) throw new UserError(`${w.ref} was fitted on invoice ${w.invoiceNo} — take it off that invoice first (reopen the job card and update the invoice).`);
}

/** Receive a part for a bike's warranty claim straight into Replacement Stock (retail stock is not changed). */
export async function addWarrantyItem(input: WarrantyItemInput) {
  return runAction(async () => {
    const user = await requirePermission('inventory', 'add');
    return withTransaction(async (conn) => {
      const v = await clean(input, { requireReceived: true }, conn);
      const ref = await nextDocNumber(conn, 'warranty_stock', 'ref_number', 'WR-', 4);
      await execute(
        `INSERT INTO warranty_stock (ref_number, bike_id, job_card_id, part_id, sku, part_name, qty, claim_no, fault, supplier_id, received_date, status, note, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'In Stock', ?, ?)`,
        [ref, v.bikeId, v.jobCardId, v.partId, v.sku, v.partName, v.qty, v.claimNo, v.fault, v.supplierId, v.receivedDate, v.note, user.name],
        conn,
      );
      await logActivity(conn, 'Inventory', `Replacement stock ${ref}: received ${v.qty} × ${v.partName} (${v.sku}) for ${v.plate}${v.claimNo ? `, claim ${v.claimNo}` : ''}`);
      return `${ref} received into Replacement Stock for ${v.plate}`;
    });
  });
}

/**
 * An ordered replacement part has arrived: it is routed into Replacement Stock ("In Stock") — never into retail stock.
 * Allowed from Job Cards (Warranty Claims) or Spare Parts, so either privilege is enough.
 */
export async function receiveWarrantyItem(itemId: number, date: string) {
  return runAction(async () => {
    const user = await getSessionUser();
    if (!user) throw new UserError('Your session has ended — please sign in again.');
    if (!hasPerm(user.permissions, 'jobs', 'edit') && !hasPerm(user.permissions, 'inventory', 'add'))
      throw new UserError('You need the Job Cards Edit or Spare Parts Add privilege to receive replacement parts. Ask an Admin to allow it.');
    const w = await getItem(itemId);
    if (w.status !== 'Ordered') throw new UserError(`${w.ref} is already ${w.status}.`);
    const d = dateStr(date, 'Received date');
    if (d > isoDate()) throw new UserError('Received date can’t be in the future.');
    if (w.orderedDate && d < w.orderedDate) throw new UserError(`Received date can’t be before it was ordered (${w.orderedDate}).`);
    await execute("UPDATE warranty_stock SET status = 'In Stock', received_date = ? WHERE id = ? AND status = 'Ordered'", [d, w.id]);
    await logActivity(undefined, 'Inventory', `Replacement stock ${w.ref} (${w.partName}) received for ${w.plate}${w.claimNo ? ` — claim ${w.claimNo}` : ''}`);
    return `${w.ref} received — now in Replacement Stock`;
  });
}

export async function updateWarrantyItem(itemId: number, input: WarrantyItemInput) {
  return runAction(async () => {
    await requirePermission('inventory', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('warranty-stock.updateWarrantyItem', [itemId, input]);
    if (held) return held;
    const old = await getItem(itemId);
    const v = await clean(input, { requireReceived: old.status !== 'Ordered' });
    await execute(
      `UPDATE warranty_stock SET bike_id = ?, job_card_id = ?, part_id = ?, sku = ?, part_name = ?, qty = ?, claim_no = ?, fault = ?,
         supplier_id = ?, received_date = ?, note = ? WHERE id = ?`,
      [v.bikeId, v.jobCardId, v.partId, v.sku, v.partName, v.qty, v.claimNo, v.fault, v.supplierId, old.status === 'Ordered' ? null : v.receivedDate, v.note, old.id],
    );
    await logActivity(undefined, 'Inventory', `Replacement stock ${old.ref}: edited (${v.qty} × ${v.partName}, ${v.plate})`);
    return `${old.ref} saved`;
  });
}

/**
 * Fitted (to the claim bike — optionally on one of its job cards), Returned (to the supplier), or back to In Stock.
 * Fitting is free of charge: nothing is billed and retail stock is not touched.
 */
export async function setWarrantyItemStatus(itemId: number, status: WarrantyStatus, date: string, jobCardId: number | null = null) {
  return runAction(async () => {
    await requirePermission('inventory', 'edit');
    const held = await holdForApproval('warranty-stock.setWarrantyItemStatus', [itemId, status, date, jobCardId]);
    if (held) return held;
    const s = oneOf(status, WARRANTY_STATUSES, 'status');
    const w = await getItem(itemId);
    notOnInvoice(w);
    if (s === 'Ordered') throw new UserError('A received part can’t go back to Ordered.');
    if (w.status === 'Ordered') throw new UserError(`${w.ref} hasn’t been received yet — press Receive first.`);
    const closed = s === 'In Stock' ? null : dateStr(date, s === 'Fitted' ? 'Fitted date' : 'Returned date');
    if (closed && closed > isoDate()) throw new UserError('The date can’t be in the future.');
    if (closed && w.receivedDate && closed < w.receivedDate) throw new UserError(`The date can’t be before it was received (${w.receivedDate}).`);
    const job = optionalId(jobCardId, 'Job card');
    if (job) {
      const [j] = await query<{ ok: number; no: string }>(
        'SELECT (j.bike_id = w.bike_id) AS ok, j.job_number AS no FROM job_cards j, warranty_stock w WHERE j.id = ? AND w.id = ?',
        [job, w.id],
      );
      if (!j) throw new UserError('Job card not found.');
      if (!Number(j.ok)) throw new UserError(`${j.no} is for another bike — a replacement part is fitted only to its claim bike (${w.plate}).`);
    }
    await execute(`UPDATE warranty_stock SET status = ?, closed_date = ?, job_card_id = COALESCE(?, job_card_id) WHERE id = ?`, [
      s,
      closed,
      s === 'Fitted' ? job : null,
      w.id,
    ]);
    const what = s === 'Fitted' ? `fitted to ${w.plate}` : s === 'Returned' ? 'returned to the supplier' : 'back in stock';
    await logActivity(undefined, 'Inventory', `Replacement stock ${w.ref} (${w.partName}): ${what}`);
    return `${w.ref} ${what}`;
  });
}

/** Delete a replacement part (an Ordered one = cancel the order). */
export async function deleteWarrantyItem(itemId: number) {
  return runAction(async () => {
    await requirePermission('inventory', 'delete');
    const held = await holdForApproval('warranty-stock.deleteWarrantyItem', [itemId]);
    if (held) return held;
    const w = await getItem(itemId);
    notOnInvoice(w);
    await execute('DELETE FROM warranty_stock WHERE id = ?', [w.id]);
    await logActivity(undefined, 'Inventory', `Replacement stock ${w.ref} (${w.partName}, ${w.plate}) ${w.status === 'Ordered' ? 'order cancelled' : 'deleted'}`);
    return `${w.ref} ${w.status === 'Ordered' ? 'order cancelled' : 'deleted'}`;
  });
}
