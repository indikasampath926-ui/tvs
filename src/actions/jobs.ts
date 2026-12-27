'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, nextDocNumber, query, withTransaction } from '@/lib/db';
import { UserError, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { cleanBike, cleanCustomer, type BikeInput, type CustomerInput } from '@/lib/registration';
import { completeBikeReminders } from '@/lib/reminders';
import { syncJobInvoice } from '@/lib/invoice-sync';
import { insertItems, sanitizeItems } from '@/lib/line-items';
import { calcItemsSubtotal, formatLKR } from '@/lib/format';
import type { LineItem } from '@/lib/types';
import { isoDate } from '@/lib/format';
import { JOB_STATUSES, type JobStatus } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

export interface NewJobInput {
  /** Ignored when `newCustomer` is given. */
  customerId: number;
  /** Register this customer (requires `newBike`) and open the job card for them, in one transaction. */
  newCustomer?: CustomerInput;
  /** Ignored when `newBike` is given. */
  bikeId: number;
  /** Register this motorcycle for the customer and open the job card on it, in one transaction. */
  newBike?: Omit<BikeInput, 'mileage'>;
  /** Optional — 0/empty leaves the job card unassigned. */
  mechanicId?: number;
  odometerIn?: number | string;
  /** Selected service types, e.g. "Full Service, Oil Change". */
  serviceTypes?: string;
  /** Extra notes. */
  reportedIssues?: string;
  laborName?: string;
  laborPrice?: number | string;
}

async function getJob(jobId: number) {
  const [job] = await query<{ id: number; jobNumber: string; plate: string; status: JobStatus; invoiced: number | null }>(
    `SELECT j.id, j.job_number AS jobNumber, b.plate_number AS plate, j.status, i.id AS invoiced
     FROM job_cards j JOIN bikes b ON b.id = j.bike_id LEFT JOIN invoices i ON i.job_card_id = j.id
     WHERE j.id = ?`,
    [jobId],
  );
  if (!job) throw new UserError('Job card not found.');
  return job;
}

/** An invoiced job card is locked while "Completed"; moving it back (e.g. to In Progress) reopens it. */
async function assertEditable(jobId: number) {
  const job = await getJob(jobId);
  if (job.invoiced && job.status === 'Completed')
    throw new UserError(`${job.jobNumber} is invoiced and Completed — change its status (e.g. to In Progress) to edit it.`);
  return job;
}

export async function createJobCard(input: NewJobInput) {
  return runAction(async () => {
    await requirePermission('jobs', 'add');
    // Only the registration plate is required; everything else on a new job card is optional.
    const newCustomer = input.newCustomer ? cleanCustomer(input.newCustomer, { quick: true }) : null;
    let customerId = newCustomer ? 0 : id(input.customerId, 'Customer');
    const mechanicId = input.mechanicId ? id(input.mechanicId, 'Mechanic') : null;
    const odometerIn = num(input.odometerIn || 0, 'Odometer', { min: 0, int: true });
    const issues = text(input.reportedIssues, 'Description', { max: 5000 });
    const serviceTypes = text(input.serviceTypes, 'Service types', { max: 255 }) || null;
    const laborPrice = num(input.laborPrice || 0, 'Labor charge', { min: 0 });
    const laborName = text(input.laborName, 'Labor description', { max: 150 }) || 'Service Labor';
    const newBike = input.newBike ? cleanBike({ ...input.newBike, mileage: odometerIn }, { quick: true }) : null;
    if (newCustomer && !newBike) throw new UserError('Enter the registration plate number.');
    // A customer saved without a name is listed as "Owner of <plate>" so they can still be found and edited later.
    if (newCustomer && newBike && !newCustomer.name) newCustomer.name = `Owner of ${newBike.plateNumber}`;

    let bikeId = 0;
    let plate: string;
    if (newBike) {
      if (!newCustomer) {
        const [cust] = await query('SELECT 1 FROM customers WHERE id = ?', [customerId]);
        if (!cust) throw new UserError('Customer not found.');
      }
      const [taken] = await query('SELECT 1 FROM bikes WHERE plate_number = ?', [newBike.plateNumber]);
      if (taken) throw new UserError(`Motorcycle ${newBike.plateNumber} is already registered.`);
      plate = newBike.plateNumber;
    } else {
      bikeId = id(input.bikeId, 'Motorcycle');
      const [bike] = await query<{ plate: string }>('SELECT plate_number AS plate FROM bikes WHERE id = ? AND customer_id = ?', [bikeId, customerId]);
      if (!bike) throw new UserError('Selected motorcycle does not belong to this customer.');
      plate = bike.plate;
    }
    let mechName: string | null = null;
    if (mechanicId) {
      const [mech] = await query<{ name: string }>('SELECT full_name AS name FROM staff WHERE id = ?', [mechanicId]);
      if (!mech) throw new UserError('Selected mechanic not found.');
      mechName = mech.name;
    }

    return withTransaction(async (conn) => {
      if (newCustomer) {
        const code = await nextDocNumber(conn, 'customers', 'customer_code', 'CUST-', 4, 1001);
        const custRes = await execute(
          'INSERT INTO customers (customer_code, full_name, phone, nic_number, address) VALUES (?, ?, ?, ?, ?)',
          [code, newCustomer.name, newCustomer.phone, newCustomer.nic, newCustomer.address],
          conn,
        );
        customerId = custRes.insertId;
        await logActivity(conn, 'Customers', `Registered new customer ${newCustomer.name} (${code}) while opening a job card`);
      }
      if (newBike) {
        const bikeRes = await execute(
          `INSERT INTO bikes (customer_id, plate_number, temp_number, make_model, chassis_no, engine_no, model_year, current_mileage)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [customerId, newBike.plateNumber, newBike.tempNumber, newBike.makeModel, newBike.chassisNo, newBike.engineNo, newBike.year, newBike.mileage],
          conn,
        );
        bikeId = bikeRes.insertId;
        await logActivity(conn, 'Customers', `Added motorcycle ${plate} (${newBike.makeModel}) while opening a job card`);
      }
      const jobNumber = await nextDocNumber(conn, 'job_cards', 'job_number', `JOB-${isoDate().slice(0, 4)}-`);
      const res = await execute(
        `INSERT INTO job_cards (job_number, customer_id, bike_id, mechanic_id, service_types, reported_issues, odometer_in)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [jobNumber, customerId, bikeId, mechanicId, serviceTypes, issues, odometerIn],
        conn,
      );
      if (laborPrice > 0) {
        await execute(
          `INSERT INTO job_card_items (job_card_id, item_type, description, quantity, unit_price) VALUES (?, 'labor', ?, 1, ?)`,
          [res.insertId, laborName, laborPrice],
          conn,
        );
      }
      await execute('UPDATE bikes SET current_mileage = GREATEST(current_mileage, ?) WHERE id = ?', [odometerIn, bikeId], conn);
      // The bike is in for service, so any pending service reminder for it is fulfilled.
      await completeBikeReminders(conn, bikeId, jobNumber, plate);
      await logActivity(
        conn,
        'Job Cards',
        `Opened Job Card ${jobNumber} for ${plate}${mechName ? `, assigned to ${mechName}` : ' (no mechanic assigned yet)'}`,
      );
      return `Job Card ${jobNumber} created`;
    });
  });
}

export async function updateJobStatus(jobId: number, status: JobStatus) {
  return runAction(async () => {
    const user = await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.updateJobStatus', [jobId, status]);
    if (held) return held;
    const job = await getJob(id(jobId, 'Job card'));
    const newStatus = oneOf(status, JOB_STATUSES, 'status');
    // "Warranty" is set by opening a warranty claim (it captures the Bike No and orders the replacement parts).
    if (newStatus === 'Warranty' && job.status !== 'Warranty') {
      const [open] = await query("SELECT 1 FROM warranty_claims WHERE job_card_id = ? AND status NOT IN ('Returned','Rejected') LIMIT 1", [job.id]);
      if (!open) throw new UserError(`Open a warranty claim to move ${job.jobNumber} to Warranty (choose Warranty in the status list).`);
    }
    // Only an Admin may mark a job Completed, or move a Completed job back to another status.
    if ((newStatus === 'Completed' || job.status === 'Completed') && newStatus !== job.status && user.role !== 'Admin')
      throw new UserError(
        newStatus === 'Completed'
          ? 'Only an Admin can change a job card to Completed.'
          : `${job.jobNumber} is Completed — only an Admin can change its status.`,
      );
    await execute('UPDATE job_cards SET status = ? WHERE id = ?', [newStatus, job.id]);
    await logActivity(undefined, 'Job Cards', `Updated ${job.jobNumber} (${job.plate}) status to "${newStatus}"`);
    return `${job.jobNumber} marked as ${newStatus}`;
  });
}

export async function assignMechanic(jobId: number, mechanicId: number) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.assignMechanic', [jobId, mechanicId]);
    if (held) return held;
    const job = await getJob(id(jobId, 'Job card'));
    const [mech] = await query<{ name: string }>('SELECT full_name AS name FROM staff WHERE id = ?', [id(mechanicId, 'Mechanic')]);
    if (!mech) throw new UserError('Mechanic not found.');
    await execute('UPDATE job_cards SET mechanic_id = ? WHERE id = ?', [mechanicId, job.id]);
    await logActivity(undefined, 'Job Cards', `Assigned ${mech.name} to ${job.jobNumber} (${job.plate})`);
    return `${mech.name} assigned to ${job.jobNumber}`;
  });
}

export async function addPartToJob(jobId: number, partId: number, qty: number | string) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.addPartToJob', [jobId, partId, qty]);
    if (held) return held;
    const job = await assertEditable(id(jobId, 'Job card'));
    const quantity = num(qty, 'Quantity', { min: 1, max: 9999, int: true });
    const [part] = await query<{ id: number; name: string; price: number; stock: number }>(
      'SELECT id, part_name AS name, selling_price AS price, stock_qty AS stock FROM inventory_parts WHERE id = ?',
      [id(partId, 'Part')],
    );
    if (!part) throw new UserError('Part not found.');
    await withTransaction(async (conn) => {
      await execute(
        `INSERT INTO job_card_items (job_card_id, item_type, part_id, description, quantity, unit_price) VALUES (?, 'part', ?, ?, ?, ?)`,
        [job.id, part.id, part.name, quantity, part.price],
        conn,
      );
      await logActivity(conn, 'Job Cards', `Added ${quantity}x ${part.name} to ${job.jobNumber}`);
      await syncJobInvoice(conn, job.id);
    });
    const warn = quantity > part.stock ? ` (only ${part.stock} in stock)` : '';
    return `Added ${part.name} to ${job.jobNumber}${job.invoiced ? ' and its invoice' : ''}${warn}`;
  });
}

/** Labour done by a staff member (credited to their payroll when invoiced). */
export async function addLaborToJob(jobId: number, staffId: number, price: number | string) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.addLaborToJob', [jobId, staffId, price]);
    if (held) return held;
    const job = await assertEditable(id(jobId, 'Job card'));
    const sid = id(staffId, 'Mechanic');
    const [staff] = await query<{ name: string }>('SELECT full_name AS name FROM staff WHERE id = ?', [sid]);
    if (!staff) throw new UserError('Selected mechanic not found.');
    const desc = staff.name;
    const amount = num(price, 'Labor charge', { min: 0 });
    await withTransaction(async (conn) => {
      await execute(
        `INSERT INTO job_card_items (job_card_id, item_type, staff_id, description, quantity, unit_price) VALUES (?, 'labor', ?, ?, 1, ?)`,
        [job.id, sid, desc, amount],
        conn,
      );
      await logActivity(conn, 'Job Cards', `Added labor "${desc}" to ${job.jobNumber}`);
      await syncJobInvoice(conn, job.id);
    });
    return `Added labor charge to ${job.jobNumber}${job.invoiced ? ' and its invoice' : ''}`;
  });
}

/**
 * "Save" on the invoice form: keep the parts / labour typed there on the job card, without issuing an invoice.
 * (A reopened, already-invoiced job's invoice follows its items, as with any other item change.)
 */
export async function saveJobItems(jobId: number, items: LineItem[]) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.saveJobItems', [jobId, items]);
    if (held) return held;
    const job = await assertEditable(id(jobId, 'Job card'));
    await withTransaction(async (conn) => {
      const clean = await sanitizeItems(Array.isArray(items) ? items : [], conn, { allowPriceOverride: true });
      await execute('DELETE FROM job_card_items WHERE job_card_id = ?', [job.id], conn);
      if (clean.length) await insertItems(conn, 'job_card_items', 'job_card_id', job.id, clean);
      await syncJobInvoice(conn, job.id);
      await logActivity(
        conn,
        'Job Cards',
        `Saved ${clean.length} item${clean.length === 1 ? '' : 's'} on ${job.jobNumber} (${formatLKR(calcItemsSubtotal(clean))})`,
      );
    });
    return `Items saved to ${job.jobNumber}${job.invoiced ? ' and its invoice' : ''} — no invoice issued`;
  });
}

export async function removeJobItem(itemId: number) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.removeJobItem', [itemId]);
    if (held) return held;
    const [item] = await query<{ jobId: number; name: string }>('SELECT job_card_id AS jobId, description AS name FROM job_card_items WHERE id = ?', [
      id(itemId, 'Item'),
    ]);
    if (!item) throw new UserError('Item not found.');
    const job = await assertEditable(item.jobId);
    await withTransaction(async (conn) => {
      await execute('DELETE FROM job_card_items WHERE id = ?', [itemId], conn);
      await logActivity(conn, 'Job Cards', `Removed "${item.name}" from ${job.jobNumber}`);
      await syncJobInvoice(conn, job.id);
    });
    return `Removed item from ${job.jobNumber}${job.invoiced ? ' and its invoice' : ''}`;
  });
}

/** Edit a job card's odometer, service types and notes (not once invoiced). */
export async function updateJobCard(jobId: number, input: { odometerIn?: number | string; serviceTypes?: string; reportedIssues?: string }) {
  return runAction(async () => {
    await requirePermission('jobs', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.updateJobCard', [jobId, input]);
    if (held) return held;
    const job = await assertEditable(id(jobId, 'Job card'));
    const odometerIn = num(input.odometerIn || 0, 'Odometer', { min: 0, int: true });
    const serviceTypes = text(input.serviceTypes, 'Service types', { max: 255 }) || null;
    const issues = text(input.reportedIssues, 'Description', { max: 5000 });
    await withTransaction(async (conn) => {
      await execute(
        'UPDATE job_cards SET odometer_in = ?, service_types = ?, reported_issues = ? WHERE id = ?',
        [odometerIn, serviceTypes, issues, job.id],
        conn,
      );
      await execute(
        'UPDATE bikes b JOIN job_cards j ON j.bike_id = b.id SET b.current_mileage = GREATEST(b.current_mileage, ?) WHERE j.id = ?',
        [odometerIn, job.id],
        conn,
      );
      await logActivity(conn, 'Job Cards', `Edited ${job.jobNumber} (${job.plate})`);
    });
    return `${job.jobNumber} updated`;
  });
}

/** Delete a job card and its parts/labor lines (not once invoiced). */
export async function deleteJobCard(jobId: number) {
  return runAction(async () => {
    await requirePermission('jobs', 'delete');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('jobs.deleteJobCard', [jobId]);
    if (held) return held;
    const job = await getJob(id(jobId, 'Job card'));
    if (job.invoiced) throw new UserError(`${job.jobNumber} is already invoiced and can't be deleted.`);
    const [claim] = await query<{ no: string }>('SELECT claim_number AS no FROM warranty_claims WHERE job_card_id = ? LIMIT 1', [job.id]);
    if (claim) throw new UserError(`${job.jobNumber} has warranty claim ${claim.no} — delete the claim first (Job Cards → Warranty Claims).`);
    await withTransaction(async (conn) => {
      await execute('DELETE FROM job_cards WHERE id = ?', [job.id], conn);
      await logActivity(conn, 'Job Cards', `Deleted ${job.jobNumber} (${job.plate})`);
    });
    return `${job.jobNumber} deleted`;
  });
}
