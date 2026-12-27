// Server-side reads for Warranty Claims and Replacement Stock. Only import from Server Components / Server Actions.
import { query } from './db';
import type { ClaimRemark, WarrantyBikeOption, WarrantyClaim, WarrantyItem, WarrantyJobOption } from './warranty-stock';

/** Table not migrated yet on this database: show empty lists instead of breaking the page. */
const missingTable = (err: unknown) => (err as { code?: string }).code === 'ER_NO_SUCH_TABLE';

const STOCK_SELECT = `
  SELECT w.id, w.ref_number AS refNumber, w.claim_id AS claimId, wc.claim_number AS claimNumber,
         w.bike_id AS bikeId, b.plate_number AS plateNumber, b.make_model AS makeModel,
         c.id AS customerId, c.full_name AS customerName, w.job_card_id AS jobCardId, j.job_number AS jobNumber,
         w.part_id AS partId, w.sku, w.part_name AS partName, w.qty, COALESCE(w.claim_no, wc.warranty_no) AS claimNo, COALESCE(w.fault, wc.fault) AS fault,
         w.supplier_id AS supplierId, s.name AS supplierName, w.ordered_date AS orderedDate, w.received_date AS receivedDate, w.status,
         w.closed_date AS closedDate, w.note, w.created_by AS createdBy, w.invoice_id AS invoiceId, inv.invoice_number AS invoiceNumber
  FROM warranty_stock w
  JOIN bikes b ON b.id = w.bike_id
  JOIN customers c ON c.id = b.customer_id
  LEFT JOIN warranty_claims wc ON wc.id = w.claim_id
  LEFT JOIN job_cards j ON j.id = w.job_card_id
  LEFT JOIN suppliers s ON s.id = w.supplier_id
  LEFT JOIN invoices inv ON inv.id = w.invoice_id`;

/** Replacement Stock (or one bike's / one claim's items), newest first. */
export async function getWarrantyStock(opts: { bikeIds?: number[]; claimIds?: number[]; inStockOnly?: boolean } = {}): Promise<WarrantyItem[]> {
  const where: string[] = opts.inStockOnly ? ["w.status = 'In Stock'"] : [];
  const params: unknown[] = [];
  for (const [col, ids] of [
    ['w.bike_id', opts.bikeIds],
    ['w.claim_id', opts.claimIds],
  ] as const) {
    if (!ids) continue;
    if (ids.length === 0) return [];
    where.push(`${col} IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  try {
    return await query<WarrantyItem>(
      `${STOCK_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY COALESCE(w.received_date, w.ordered_date) DESC, w.id DESC`,
      params,
    );
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

export async function getWarrantyBikeOptions(): Promise<WarrantyBikeOption[]> {
  return query<WarrantyBikeOption>(
    `SELECT b.id, b.plate_number AS plateNumber, b.make_model AS makeModel, c.full_name AS customerName
     FROM bikes b JOIN customers c ON c.id = b.customer_id ORDER BY b.plate_number`,
  );
}

/** Recent job cards (for linking a part to the job it came from). */
export async function getWarrantyJobOptions(): Promise<WarrantyJobOption[]> {
  return query<WarrantyJobOption>(
    `SELECT id, job_number AS jobNumber, bike_id AS bikeId, created_at AS createdAt FROM job_cards ORDER BY id DESC LIMIT 5000`,
  );
}

/** Parts waiting in Replacement Stock (for the tab badge). */
export async function getWarrantyInStockCount(): Promise<number> {
  try {
    const [r] = await query<{ n: number }>("SELECT COUNT(*) AS n FROM warranty_stock WHERE status = 'In Stock'");
    return Number(r?.n ?? 0);
  } catch (err) {
    if (missingTable(err)) return 0;
    throw err;
  }
}

// ---------------------------------------------------------------- Warranty Claims

/** Every claim (or the claims of some job cards / bikes), newest first, with its parts and remarks. */
export async function getWarrantyClaims(opts: { jobCardIds?: number[]; bikeIds?: number[] } = {}): Promise<WarrantyClaim[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  for (const [col, ids] of [
    ['wc.job_card_id', opts.jobCardIds],
    ['wc.bike_id', opts.bikeIds],
  ] as const) {
    if (!ids) continue;
    if (ids.length === 0) return [];
    where.push(`${col} IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  let claims: Omit<WarrantyClaim, 'parts' | 'remarks'>[];
  try {
    claims = await query<Omit<WarrantyClaim, 'parts' | 'remarks'>>(
      `SELECT wc.id, wc.claim_number AS claimNumber, wc.job_card_id AS jobCardId, j.job_number AS jobNumber, j.status AS jobStatus,
              wc.bike_id AS bikeId, wc.plate_number AS plateNumber, b.make_model AS makeModel,
              c.id AS customerId, c.full_name AS customerName, c.phone AS customerPhone,
              wc.warranty_no AS warrantyNo, wc.fault, wc.supplier_id AS supplierId, s.name AS supplierName, wc.status,
              wc.send_date AS sendDate, wc.complete_date AS completeDate, wc.return_date AS returnDate,
              wc.created_by AS createdBy, wc.created_at AS createdAt
       FROM warranty_claims wc
       JOIN job_cards j ON j.id = wc.job_card_id
       JOIN bikes b ON b.id = wc.bike_id
       JOIN customers c ON c.id = b.customer_id
       LEFT JOIN suppliers s ON s.id = wc.supplier_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY wc.id DESC`,
      params,
    );
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
  if (!claims.length) return [];
  const ids = claims.map((c) => c.id);
  const [parts, remarks] = await Promise.all([
    getWarrantyStock({ claimIds: ids }),
    query<ClaimRemark & { claimId: number }>(
      `SELECT id, claim_id AS claimId, remark, created_by AS createdBy, created_at AS createdAt
       FROM warranty_claim_remarks WHERE claim_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`,
      ids,
    ),
  ]);
  return claims.map((c) => ({
    ...c,
    parts: parts.filter((p) => p.claimId === c.id).sort((a, b) => a.id - b.id),
    remarks: remarks.filter((r) => r.claimId === c.id).map(({ claimId: _claimId, ...r }) => r),
  }));
}

/** The claim number of each job card that has one (for the job cards list). */
export async function getClaimNumbersByJob(): Promise<Record<number, { id: number; claimNumber: string; status: string }>> {
  try {
    const rows = await query<{ jobId: number; id: number; claimNumber: string; status: string }>(
      'SELECT job_card_id AS jobId, id, claim_number AS claimNumber, status FROM warranty_claims ORDER BY id',
    );
    return Object.fromEntries(rows.map((r) => [r.jobId, { id: r.id, claimNumber: r.claimNumber, status: r.status }]));
  } catch (err) {
    if (missingTable(err)) return {};
    throw err;
  }
}
