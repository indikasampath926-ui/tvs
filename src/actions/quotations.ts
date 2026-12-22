'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity, nextDocNumber, query, withTransaction } from '@/lib/db';
import { UserError, id, num, runAction, text } from '@/lib/action-utils';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import { insertItems, sanitizeItems } from '@/lib/line-items';
import { cleanBike, cleanCustomer } from '@/lib/registration';
import { PLATE_HINT, formatPlate, isValidPlate } from '@/lib/plate';
import { completeBikeReminders } from '@/lib/reminders';
import type { LineItem } from '@/lib/types';
import { holdForApproval } from '@/lib/approvals';

/** Everything typed on the quotation form is optional. */
export interface QuotationInput {
  name?: string;
  phone?: string;
  plate?: string;
  model?: string;
  discount: number | string;
  validDays: number | string;
  notes?: string;
  items: LineItem[];
}

/** Letters and digits only, upper-case — so "wp 7878" matches "WP-7878". */
const PLATE_KEY_SQL = "UPPER(REPLACE(REPLACE(plate_number, ' ', ''), '-', ''))";
const plateKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Validates the form and links it to a registered bike (by plate) or, failing that, a registered customer (by phone),
 *  so the quotation shows up in their history and can be converted to a job card. */
async function prepareQuotation(input: QuotationInput) {
  const name = text(input.name, 'Customer name', { max: 120 });
  const phone = text(input.phone, 'Phone', { max: 20 });
  const plate = formatPlate(text(input.plate, 'Bike plate', { max: 25 }));
  if (plate && !isValidPlate(plate)) throw new UserError(`Bike plate "${plate}" is not valid. ${PLATE_HINT}`);
  const model = text(input.model, 'Model', { max: 100 });
  const discount = num(input.discount || 0, 'Discount', { min: 0 });
  const validDays = num(input.validDays || 7, 'Validity', { min: 1, max: 365, int: true });
  const notes = text(input.notes, 'Notes', { max: 2000 }) || 'Standard service estimate.';

  let customerId: number | null = null;
  let bikeId: number | null = null;
  let linkedName: string | null = null;
  if (plate && plateKey(plate)) {
    const [bike] = await query<{ id: number; customerId: number; name: string }>(
      `SELECT b.id, b.customer_id AS customerId, c.full_name AS name
       FROM bikes b JOIN customers c ON c.id = b.customer_id WHERE ${PLATE_KEY_SQL.replace('plate_number', 'b.plate_number')} = ? LIMIT 1`,
      [plateKey(plate)],
    );
    if (bike) ({ id: bikeId, customerId, name: linkedName } = bike);
  }
  if (!customerId && phone.replace(/\D/g, '').length >= 9) {
    const [cust] = await query<{ id: number; name: string }>(
      "SELECT id, full_name AS name FROM customers WHERE REPLACE(REPLACE(phone, ' ', ''), '-', '') = ? LIMIT 1",
      [phone.replace(/[\s-]/g, '')],
    );
    if (cust) ({ id: customerId, name: linkedName } = cust);
  }
  return { name, phone, plate, model, discount, validDays, notes, customerId, bikeId, forWhom: name || linkedName || plate || 'walk-in customer' };
}

export async function createQuotation(input: QuotationInput) {
  return runAction(async () => {
    await requirePermission('quotations', 'add');
    const q = await prepareQuotation(input);
    return withTransaction(async (conn) => {
      const items = await sanitizeItems(input.items, conn);
      const subtotal = calcItemsSubtotal(items);
      if (q.discount > subtotal) throw new UserError('Discount cannot exceed the subtotal.');
      const quoteNumber = await nextDocNumber(conn, 'quotations', 'quote_number', `QT-${isoDate().slice(0, 4)}-`);
      const res = await execute(
        `INSERT INTO quotations (quote_number, customer_id, bike_id, guest_name, guest_phone, guest_plate, guest_model,
                                 quote_date, valid_until, discount, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [quoteNumber, q.customerId, q.bikeId, q.name || null, q.phone || null, q.plate || null, q.model || null, isoDate(), isoDate(q.validDays), q.discount, q.notes],
        conn,
      );
      await insertItems(conn, 'quotation_items', 'quotation_id', res.insertId, items);
      await logActivity(conn, 'Quotations', `Generated Quotation ${quoteNumber} (${formatLKR(subtotal - q.discount)}) for ${q.forWhom}`);
      return `Quotation ${quoteNumber} created`;
    });
  });
}

/** Edit a pending quotation: details, items, discount, validity (counted from the original quote date) and notes. */
export async function updateQuotation(quotationId: number, input: QuotationInput) {
  return runAction(async () => {
    await requirePermission('quotations', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('quotations.updateQuotation', [quotationId, input]);
    if (held) return held;
    const qid = id(quotationId, 'Quotation');
    const q = await prepareQuotation(input);
    return withTransaction(async (conn) => {
      const [cur] = await query<{ num: string; status: string }>(
        'SELECT quote_number AS num, status FROM quotations WHERE id = ? FOR UPDATE',
        [qid],
        conn,
      );
      if (!cur) throw new UserError('Quotation not found.');
      if (cur.status !== 'Pending') throw new UserError(`${cur.num} is already ${cur.status.toLowerCase()} and can no longer be edited.`);
      const items = await sanitizeItems(input.items, conn);
      const subtotal = calcItemsSubtotal(items);
      if (q.discount > subtotal) throw new UserError('Discount cannot exceed the subtotal.');
      await execute(
        `UPDATE quotations SET customer_id = ?, bike_id = ?, guest_name = ?, guest_phone = ?, guest_plate = ?, guest_model = ?,
                valid_until = DATE_ADD(quote_date, INTERVAL ? DAY), discount = ?, notes = ?
         WHERE id = ?`,
        [q.customerId, q.bikeId, q.name || null, q.phone || null, q.plate || null, q.model || null, q.validDays, q.discount, q.notes, qid],
        conn,
      );
      await execute('DELETE FROM quotation_items WHERE quotation_id = ?', [qid], conn);
      await insertItems(conn, 'quotation_items', 'quotation_id', qid, items);
      await logActivity(conn, 'Quotations', `Edited Quotation ${cur.num} (${formatLKR(subtotal - q.discount)}) for ${q.forWhom}`);
      return `Quotation ${cur.num} updated`;
    });
  });
}

/** Bike/customer details for converting a quotation that isn't linked to a registered bike yet. */
export interface ConvertBikeInput {
  plate: string;
  model?: string;
  year?: string;
  chassisNo?: string;
  engineNo?: string;
  mileage?: number | string;
  name?: string;
  phone?: string;
  nic?: string;
  address?: string;
}

export async function convertQuotationToJob(quotationId: number, mechanicId?: number, bikeInput?: ConvertBikeInput) {
  return runAction(async () => {
    await requirePermission('jobs', 'add');
    const qid = id(quotationId, 'Quotation');
    const mid = mechanicId ? id(mechanicId, 'Mechanic') : null;
    return withTransaction(async (conn) => {
      const [q] = await query<{ id: number; num: string; customerId: number | null; bikeId: number | null; notes: string | null; status: string; mileage: number | null }>(
        `SELECT q.id, q.quote_number AS num, q.customer_id AS customerId, q.bike_id AS bikeId, q.notes, q.status,
                b.current_mileage AS mileage
         FROM quotations q LEFT JOIN bikes b ON b.id = q.bike_id WHERE q.id = ? FOR UPDATE`,
        [qid],
        conn,
      );
      if (!q) throw new UserError('Quotation not found.');
      if (q.status !== 'Pending') throw new UserError(`${q.num} is already ${q.status.toLowerCase()}.`);

      // Not linked to a registered bike yet: use the registered bike with that plate, or register the bike (and owner) now.
      if (!q.bikeId) {
        const bike = cleanBike(
          {
            plateNumber: bikeInput?.plate ?? '',
            makeModel: bikeInput?.model ?? '',
            year: bikeInput?.year,
            chassisNo: bikeInput?.chassisNo,
            engineNo: bikeInput?.engineNo,
            mileage: bikeInput?.mileage ?? 0,
          },
          { quick: true },
        );
        const [existing] = await query<{ id: number; customerId: number; mileage: number }>(
          `SELECT id, customer_id AS customerId, current_mileage AS mileage FROM bikes WHERE ${PLATE_KEY_SQL} = ? LIMIT 1`,
          [plateKey(bike.plateNumber)],
          conn,
        );
        if (existing) {
          q.bikeId = existing.id;
          q.customerId = existing.customerId;
          q.mileage = existing.mileage;
        } else {
          if (!q.customerId) {
            const cust = cleanCustomer(
              { name: bikeInput?.name ?? '', phone: bikeInput?.phone ?? '', nic: bikeInput?.nic, address: bikeInput?.address },
              { quick: true },
            );
            const code = await nextDocNumber(conn, 'customers', 'customer_code', 'CUST-', 4, 1001);
            const custRes = await execute(
              'INSERT INTO customers (customer_code, full_name, phone, nic_number, address) VALUES (?, ?, ?, ?, ?)',
              [code, cust.name || `Owner of ${bike.plateNumber}`, cust.phone, cust.nic, cust.address],
              conn,
            );
            q.customerId = custRes.insertId;
            await logActivity(conn, 'Customers', `Registered customer ${cust.name || bike.plateNumber} (${code}) from Quotation ${q.num}`);
          }
          const bikeRes = await execute(
            `INSERT INTO bikes (customer_id, plate_number, make_model, chassis_no, engine_no, model_year, current_mileage)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [q.customerId, bike.plateNumber, bike.makeModel, bike.chassisNo, bike.engineNo, bike.year, bike.mileage],
            conn,
          );
          q.bikeId = bikeRes.insertId;
          q.mileage = bike.mileage;
          await logActivity(conn, 'Customers', `Registered motorcycle ${bike.plateNumber} from Quotation ${q.num}`);
        }
        await execute('UPDATE quotations SET customer_id = ?, bike_id = ? WHERE id = ?', [q.customerId, q.bikeId, q.id], conn);
      }

      const jobNumber = await nextDocNumber(conn, 'job_cards', 'job_number', `JOB-${isoDate().slice(0, 4)}-`);
      const res = await execute(
        `INSERT INTO job_cards (job_number, customer_id, bike_id, mechanic_id, quotation_id, reported_issues, odometer_in)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [jobNumber, q.customerId, q.bikeId, mid, q.id, `Converted from Quotation ${q.num}: ${q.notes ?? ''}`.trim(), q.mileage ?? 0],
        conn,
      );
      await execute(
        `INSERT INTO job_card_items (job_card_id, item_type, part_id, staff_id, description, quantity, unit_price, discount)
         SELECT ?, item_type, part_id, staff_id, description, quantity, unit_price, discount FROM quotation_items WHERE quotation_id = ? ORDER BY id`,
        [res.insertId, q.id],
        conn,
      );
      // The quotation discount is pre-filled on the invoice form via job_cards.quotation_id.
      await execute(`UPDATE quotations SET status = 'Converted' WHERE id = ?`, [q.id], conn);
      // The bike is in for service, so any pending service reminder for it is fulfilled.
      const [bikeRow] = await query<{ plate: string }>('SELECT plate_number AS plate FROM bikes WHERE id = ?', [q.bikeId], conn);
      await completeBikeReminders(conn, q.bikeId!, jobNumber, bikeRow?.plate ?? '');
      await logActivity(conn, 'Quotations', `Converted Quotation ${q.num} into Job Card ${jobNumber}`);
      return `Converted ${q.num} to Job Card ${jobNumber}`;
    });
  });
}

export async function rejectQuotation(quotationId: number) {
  return runAction(async () => {
    await requirePermission('quotations', 'edit');
    // Staff edits wait for an Admin's approval (Approvals page) when this section needs it.
    const held = await holdForApproval('quotations.rejectQuotation', [quotationId]);
    if (held) return held;
    const [q] = await query<{ num: string; status: string }>(
      'SELECT quote_number AS num, status FROM quotations WHERE id = ?',
      [id(quotationId, 'Quotation')],
    );
    if (!q) throw new UserError('Quotation not found.');
    if (q.status !== 'Pending') throw new UserError(`${q.num} is already ${q.status.toLowerCase()}.`);
    await execute(`UPDATE quotations SET status = 'Rejected' WHERE id = ?`, [quotationId]);
    await logActivity(undefined, 'Quotations', `Marked Quotation ${q.num} as rejected by customer`);
    return `${q.num} marked as rejected`;
  });
}
