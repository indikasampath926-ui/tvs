// Server-side read for Purchases → Supplier Ledger. Only import from Server Components / Server Actions.
import { query } from './db';
import { isoDate } from './format';
import type { LedgerEntry, LedgerPending } from './supplier-ledger';

const n = (v: unknown) => Number(v) || 0;
const missing = (err: unknown) => ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes((err as { code?: string }).code ?? '');

/** Warranty tables may not be migrated yet on a database: the ledger then shows money only. */
async function safe<T>(p: Promise<T[]>): Promise<T[]> {
  try {
    return await p;
  } catch (err) {
    if (missing(err)) return [];
    throw err;
  }
}

export async function getSupplierLedger(): Promise<{ entries: LedgerEntry[]; pending: LedgerPending[] }> {
  const today = isoDate();
  const [bills, payments, sent, received, returned, ordered] = await Promise.all([
    query<{ id: number; supplierId: number; billNo: string | null; date: string; total: number; paid: number; type: string; dueDate: string | null; chequeNo: string | null; chequeStatus: string; status: string; lineQty: number }>(
      `SELECT pi.id, pi.supplier_id AS supplierId, pi.bill_no AS billNo, pi.bill_date AS date, pi.total, pi.paid_amount AS paid, pi.payment_type AS type,
              pi.due_date AS dueDate, pi.cheque_no AS chequeNo, pi.cheque_status AS chequeStatus, pi.status,
              (SELECT COALESCE(SUM(quantity), 0) FROM purchase_invoice_items WHERE purchase_id = pi.id) AS lineQty
       FROM purchase_invoices pi`,
    ),
    query<{ id: number; purchaseId: number; supplierId: number; billNo: string | null; date: string; amount: number; method: string; chequeNo: string | null; chequeStatus: string; note: string | null }>(
      `SELECT pp.id, pp.purchase_id AS purchaseId, pi.supplier_id AS supplierId, pi.bill_no AS billNo, pp.pay_date AS date, pp.amount, pp.method, pp.cheque_no AS chequeNo,
              pp.cheque_status AS chequeStatus, pp.note
       FROM purchase_payments pp JOIN purchase_invoices pi ON pi.id = pp.purchase_id`,
    ),
    // Claims sent to the supplier: the faulty parts go out (one line per claim, with the parts claimed).
    safe(
      query<{ id: number; supplierId: number; claim: string; warrantyNo: string | null; date: string; plate: string; qty: number; value: number; parts: string | null }>(
        `SELECT wc.id, wc.supplier_id AS supplierId, wc.claim_number AS claim, wc.warranty_no AS warrantyNo, wc.send_date AS date, b.plate_number AS plate,
                COALESCE(SUM(w.qty), 0) AS qty, COALESCE(SUM(w.qty * COALESCE(ip.cost_price, 0)), 0) AS value,
                GROUP_CONCAT(CONCAT(w.qty, ' × ', w.part_name) ORDER BY w.id SEPARATOR ', ') AS parts
         FROM warranty_claims wc JOIN bikes b ON b.id = wc.bike_id
         LEFT JOIN warranty_stock w ON w.claim_id = wc.id LEFT JOIN inventory_parts ip ON ip.id = w.part_id
         WHERE wc.supplier_id IS NOT NULL AND wc.send_date IS NOT NULL
         GROUP BY wc.id, wc.supplier_id, wc.claim_number, wc.warranty_no, wc.send_date, b.plate_number`,
      ),
    ),
    ...(['received', 'returned', 'ordered'] as const).map((which) =>
      safe(
        query<{ id: number; supplierId: number; ref: string; claim: string | null; claimId: number | null; warrantyNo: string | null; date: string | null; plate: string; name: string; sku: string; qty: number; value: number }>(
          `SELECT w.id, COALESCE(w.supplier_id, wc.supplier_id) AS supplierId, w.ref_number AS ref, wc.claim_number AS claim, w.claim_id AS claimId,
                  COALESCE(wc.warranty_no, w.claim_no) AS warrantyNo,
                  ${which === 'received' ? 'w.received_date' : which === 'returned' ? 'w.closed_date' : 'w.ordered_date'} AS date,
                  b.plate_number AS plate, w.part_name AS name, w.sku, w.qty, w.qty * COALESCE(ip.cost_price, 0) AS value
           FROM warranty_stock w JOIN bikes b ON b.id = w.bike_id
           LEFT JOIN warranty_claims wc ON wc.id = w.claim_id LEFT JOIN inventory_parts ip ON ip.id = w.part_id
           WHERE COALESCE(w.supplier_id, wc.supplier_id) IS NOT NULL AND ${
             which === 'received' ? 'w.received_date IS NOT NULL' : which === 'returned' ? "w.status = 'Returned' AND w.closed_date IS NOT NULL" : "w.status = 'Ordered'"
           }`,
        ),
      ),
    ),
  ]);

  const blank = { credit: 0, debit: 0, qtyOut: 0, qtyIn: 0, value: 0, note: null, href: null, purchaseId: null };
  const bill = (no: string | null) => (no ? `Invoice ${no}` : 'Invoice (no number)');
  const entries: LedgerEntry[] = [
    ...bills.map((b) => ({
      ...blank,
      supplierId: b.supplierId,
      date: b.date,
      kind: 'Purchase' as const,
      ref: bill(b.billNo),
      details: `${n(b.lineQty)} part(s) • ${b.type}${b.type === 'Cheque' && b.chequeNo ? ` #${b.chequeNo}` : ''}`,
      credit: n(b.total),
      purchaseId: b.id,
    })),
    ...payments.map((p) => ({
      ...blank,
      supplierId: p.supplierId,
      date: p.date,
      kind: 'Payment' as const,
      ref: bill(p.billNo),
      details: `${p.method}${p.chequeNo ? ` #${p.chequeNo}` : ''}${p.note ? ` — ${p.note}` : ''}`,
      debit: n(p.amount),
      note: p.method === 'Cheque' && p.chequeStatus === 'Pending' ? 'Cheque not cleared yet' : null,
      purchaseId: p.purchaseId,
    })),
    ...sent.map((c) => ({
      ...blank,
      supplierId: c.supplierId,
      date: c.date,
      kind: 'Warranty Sent' as const,
      ref: c.claim,
      details: `${c.parts ?? 'Claim sent'} • ${c.plate}${c.warrantyNo ? ` • Warranty ${c.warrantyNo}` : ''}`,
      qtyOut: n(c.qty),
      value: n(c.value),
      href: `/job-cards/warranty?claim=${c.id}`,
    })),
    ...received.map((w) => ({
      ...blank,
      supplierId: w.supplierId,
      date: w.date!,
      kind: 'Warranty Received' as const,
      ref: w.ref,
      details: `${w.qty} × ${w.name} (${w.sku}) • ${w.plate}${w.claim ? ` • ${w.claim}` : ''}${w.warrantyNo ? ` • Warranty ${w.warrantyNo}` : ''}`,
      qtyIn: n(w.qty),
      value: n(w.value),
      href: w.claimId ? `/job-cards/warranty?claim=${w.claimId}` : '/inventory/warranty',
    })),
    ...returned.map((w) => ({
      ...blank,
      supplierId: w.supplierId,
      date: w.date!,
      kind: 'Warranty Returned' as const,
      ref: w.ref,
      details: `${w.qty} × ${w.name} (${w.sku}) returned • ${w.plate}${w.claim ? ` • ${w.claim}` : ''}`,
      qtyOut: n(w.qty),
      value: n(w.value),
      href: '/inventory/warranty',
    })),
  ];

  const pending: LedgerPending[] = [
    ...bills
      .filter((b) => b.type !== 'Cash' && b.status !== 'Done' && n(b.total) - n(b.paid) > 0.005)
      .map((b) => ({
        supplierId: b.supplierId,
        kind: b.type === 'Cheque' ? ('Cheque' as const) : ('Credit Due' as const),
        date: b.dueDate,
        ref: bill(b.billNo),
        details: b.type === 'Cheque' ? `Cheque${b.chequeNo ? ` #${b.chequeNo}` : ''} dated ${b.dueDate ?? '—'}` : b.dueDate ? `Due ${b.dueDate}` : 'No due date',
        amount: Math.round((n(b.total) - n(b.paid)) * 100) / 100,
        qty: 0,
        overdue: !!b.dueDate && b.dueDate < today,
        purchaseId: b.id,
      })),
    ...payments
      .filter((p) => p.method === 'Cheque' && p.chequeStatus === 'Pending')
      .map((p) => ({
        supplierId: p.supplierId,
        kind: 'Cheque' as const,
        date: p.date,
        ref: bill(p.billNo),
        details: `Cheque${p.chequeNo ? ` #${p.chequeNo}` : ''} paid — not cleared yet`,
        amount: n(p.amount),
        qty: 0,
        overdue: false,
        purchaseId: p.purchaseId,
      })),
    ...ordered.map((w) => ({
      supplierId: w.supplierId,
      kind: 'Replacement Due' as const,
      date: w.date,
      ref: w.ref,
      details: `${w.qty} × ${w.name} (${w.sku}) on order • ${w.plate}${w.claim ? ` • ${w.claim}` : ''}`,
      amount: n(w.value),
      qty: n(w.qty),
      overdue: false,
      purchaseId: null,
    })),
  ];
  return { entries, pending };
}
