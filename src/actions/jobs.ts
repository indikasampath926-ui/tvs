'use server';

import { execute, logActivity, nextDocNumber, query, withTransaction } from '@/lib/db';
import { UserError, id, num, oneOf, runAction, text } from '@/lib/action-utils';
import { CURRENT_USER } from '@/lib/config';
import { isoDate } from '@/lib/format';
import { JOB_STATUSES, type JobStatus } from '@/lib/types';

export interface NewJobInput {
  customerId: number;
  bikeId: number;
  mechanicId: number;
  odometerIn: number | string;
  reportedIssues: string;
  laborName?: string;
  laborPrice?: number | string;
}

async function getJob(jobId: number) {
  const [job] = await query<{ id: number; jobNumber: string; plate: string; invoiced: number | null }>(
    `SELECT j.id, j.job_number AS jobNumber, b.plate_number AS plate, i.id AS invoiced
     FROM job_cards j JOIN bikes b ON b.id = j.bike_id LEFT JOIN invoices i ON i.job_card_id = j.id
     WHERE j.id = ?`,
    [jobId],
  );
  if (!job) throw new UserError('Job card not found.');
  return job;
}

async function assertEditable(jobId: number) {
  const job = await getJob(jobId);
  if (job.invoiced) throw new UserError(`${job.jobNumber} is already invoiced and can no longer be edited.`);
  return job;
}

export async function createJobCard(input: NewJobInput) {
  return runAction(async () => {
    const customerId = id(input.customerId, 'Customer');
    const bikeId = id(input.bikeId, 'Motorcycle');
    const mechanicId = id(input.mechanicId, 'Mechanic');
    const odometerIn = num(input.odometerIn || 0, 'Odometer', { min: 0, int: true });
    const issues = text(input.reportedIssues, 'Reported issues', { required: true, max: 5000 });
    const laborPrice = num(input.laborPrice || 0, 'Labor charge', { min: 0 });
    const laborName = text(input.laborName, 'Labor description', { max: 150 }) || 'Service Labor';

    const [bike] = await query<{ plate: string }>(
      'SELECT plate_number AS plate FROM bikes WHERE id = ? AND customer_id = ?',
      [bikeId, customerId],
    );
    if (!bike) throw new UserError('Selected motorcycle does not belong to this customer.');
    const [mech] = await query<{ name: string }>('SELECT full_name AS name FROM staff WHERE id = ?', [mechanicId]);
    if (!mech) throw new UserError('Selected mechanic not found.');

    return withTransaction(async (conn) => {
      const jobNumber = await nextDocNumber(conn, 'job_cards', 'job_number', `JOB-${isoDate().slice(0, 4)}-`);
      const res = await execute(
        `INSERT INTO job_cards (job_number, customer_id, bike_id, mechanic_id, reported_issues, odometer_in)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [jobNumber, customerId, bikeId, mechanicId, issues, odometerIn],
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
      await logActivity(conn, 'Job Cards', `Opened Job Card ${jobNumber} for ${bike.plate}, assigned to ${mech.name}`, CURRENT_USER.name);
      return `Job Card ${jobNumber} created`;
    });
  });
}

export async function updateJobStatus(jobId: number, status: JobStatus) {
  return runAction(async () => {
    const job = await getJob(id(jobId, 'Job card'));
    const newStatus = oneOf(status, JOB_STATUSES, 'status');
    await execute('UPDATE job_cards SET status = ? WHERE id = ?', [newStatus, job.id]);
    await logActivity(undefined, 'Job Cards', `Updated ${job.jobNumber} (${job.plate}) status to "${newStatus}"`);
    return `${job.jobNumber} marked as ${newStatus}`;
  });
}

export async function assignMechanic(jobId: number, mechanicId: number) {
  return runAction(async () => {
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
    const job = await assertEditable(id(jobId, 'Job card'));
    const quantity = num(qty, 'Quantity', { min: 1, max: 9999, int: true });
    const [part] = await query<{ id: number; name: string; price: number; stock: number }>(
      'SELECT id, part_name AS name, selling_price AS price, stock_qty AS stock FROM inventory_parts WHERE id = ?',
      [id(partId, 'Part')],
    );
    if (!part) throw new UserError('Part not found.');
    await execute(
      `INSERT INTO job_card_items (job_card_id, item_type, part_id, description, quantity, unit_price) VALUES (?, 'part', ?, ?, ?, ?)`,
      [job.id, part.id, part.name, quantity, part.price],
    );
    await logActivity(undefined, 'Job Cards', `Added ${quantity}x ${part.name} to ${job.jobNumber}`);
    const warn = quantity > part.stock ? ` (only ${part.stock} in stock)` : '';
    return `Added ${part.name} to ${job.jobNumber}${warn}`;
  });
}

export async function addLaborToJob(jobId: number, name: string, price: number | string) {
  return runAction(async () => {
    const job = await assertEditable(id(jobId, 'Job card'));
    const desc = text(name, 'Labor description', { required: true, max: 150 });
    const amount = num(price, 'Labor charge', { min: 0 });
    await execute(
      `INSERT INTO job_card_items (job_card_id, item_type, description, quantity, unit_price) VALUES (?, 'labor', ?, 1, ?)`,
      [job.id, desc, amount],
    );
    await logActivity(undefined, 'Job Cards', `Added labor "${desc}" to ${job.jobNumber}`);
    return `Added labor charge to ${job.jobNumber}`;
  });
}

export async function removeJobItem(itemId: number) {
  return runAction(async () => {
    const [item] = await query<{ jobId: number; name: string }>(
      'SELECT job_card_id AS jobId, description AS name FROM job_card_items WHERE id = ?',
      [id(itemId, 'Item')],
    );
    if (!item) throw new UserError('Item not found.');
    const job = await assertEditable(item.jobId);
    await execute('DELETE FROM job_card_items WHERE id = ?', [itemId]);
    await logActivity(undefined, 'Job Cards', `Removed "${item.name}" from ${job.jobNumber}`);
    return `Removed item from ${job.jobNumber}`;
  });
}
