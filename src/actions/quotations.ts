'use server';

import { execute, logActivity, nextDocNumber, query, withTransaction } from '@/lib/db';
import { UserError, id, num, runAction, text } from '@/lib/action-utils';
import { calcItemsSubtotal, formatLKR, isoDate } from '@/lib/format';
import { insertItems, sanitizeItems } from '@/lib/line-items';
import type { LineItem } from '@/lib/types';

export interface QuotationInput {
  customerId: number;
  bikeId: number;
  discount: number | string;
  validDays: number | string;
  notes?: string;
  items: LineItem[];
}

export async function createQuotation(input: QuotationInput) {
  return runAction(async () => {
    const customerId = id(input.customerId, 'Customer');
    const bikeId = id(input.bikeId, 'Motorcycle');
    const discount = num(input.discount || 0, 'Discount', { min: 0 });
    const validDays = num(input.validDays || 7, 'Validity', { min: 1, max: 365, int: true });
    const notes = text(input.notes, 'Notes', { max: 2000 }) || 'Standard service estimate.';

    const [owner] = await query<{ name: string }>(
      'SELECT c.full_name AS name FROM bikes b JOIN customers c ON c.id = b.customer_id WHERE b.id = ? AND c.id = ?',
      [bikeId, customerId],
    );
    if (!owner) throw new UserError('Selected motorcycle does not belong to this customer.');

    return withTransaction(async (conn) => {
      const items = await sanitizeItems(input.items, conn);
      const subtotal = calcItemsSubtotal(items);
      if (discount > subtotal) throw new UserError('Discount cannot exceed the subtotal.');
      const quoteNumber = await nextDocNumber(conn, 'quotations', 'quote_number', `QT-${isoDate().slice(0, 4)}-`);
      const res = await execute(
        `INSERT INTO quotations (quote_number, customer_id, bike_id, quote_date, valid_until, discount, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [quoteNumber, customerId, bikeId, isoDate(), isoDate(validDays), discount, notes],
        conn,
      );
      await insertItems(conn, 'quotation_items', 'quotation_id', res.insertId, items);
      await logActivity(conn, 'Quotations', `Generated Quotation ${quoteNumber} (${formatLKR(subtotal - discount)}) for ${owner.name}`);
      return `Quotation ${quoteNumber} created`;
    });
  });
}

export async function convertQuotationToJob(quotationId: number, mechanicId: number) {
  return runAction(async () => {
    const qid = id(quotationId, 'Quotation');
    const mid = id(mechanicId, 'Mechanic');
    return withTransaction(async (conn) => {
      const [q] = await query<{ id: number; num: string; customerId: number; bikeId: number; notes: string | null; status: string; mileage: number }>(
        `SELECT q.id, q.quote_number AS num, q.customer_id AS customerId, q.bike_id AS bikeId, q.notes, q.status,
                b.current_mileage AS mileage
         FROM quotations q JOIN bikes b ON b.id = q.bike_id WHERE q.id = ? FOR UPDATE`,
        [qid],
        conn,
      );
      if (!q) throw new UserError('Quotation not found.');
      if (q.status !== 'Pending') throw new UserError(`${q.num} is already ${q.status.toLowerCase()}.`);

      const jobNumber = await nextDocNumber(conn, 'job_cards', 'job_number', `JOB-${isoDate().slice(0, 4)}-`);
      const res = await execute(
        `INSERT INTO job_cards (job_number, customer_id, bike_id, mechanic_id, quotation_id, reported_issues, odometer_in)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [jobNumber, q.customerId, q.bikeId, mid, q.id, `Converted from Quotation ${q.num}: ${q.notes ?? ''}`.trim(), q.mileage],
        conn,
      );
      await execute(
        `INSERT INTO job_card_items (job_card_id, item_type, part_id, description, quantity, unit_price, discount)
         SELECT ?, item_type, part_id, description, quantity, unit_price, discount FROM quotation_items WHERE quotation_id = ? ORDER BY id`,
        [res.insertId, q.id],
        conn,
      );
      // The quotation discount is pre-filled on the invoice form via job_cards.quotation_id.
      await execute(`UPDATE quotations SET status = 'Converted' WHERE id = ?`, [q.id], conn);
      await logActivity(conn, 'Quotations', `Converted Quotation ${q.num} into Job Card ${jobNumber}`);
      return `Converted ${q.num} to Job Card ${jobNumber}`;
    });
  });
}

export async function rejectQuotation(quotationId: number) {
  return runAction(async () => {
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
