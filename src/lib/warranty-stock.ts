// Shared (browser + server): Warranty Claims (Job Cards) and Replacement Stock (Spare Parts).
//
// A job card moved to "Warranty" opens a claim; the claim orders replacement parts. When an ordered part arrives it is
// routed into Replacement Stock — its own table (warranty_stock), which never changes inventory_parts.stock_qty, so a
// replacement part can't be sold, put on a bill or listed in retail stock. Every row stays linked to its claim, bike and job.

// ---------------------------------------------------------------- Replacement Stock

export const WARRANTY_STATUSES = ['Ordered', 'In Stock', 'Fitted', 'Returned'] as const;
export type WarrantyStatus = (typeof WARRANTY_STATUSES)[number];

/** What each status means, for labels and tooltips. */
export const WARRANTY_STATUS_HINT: Record<WarrantyStatus, string> = {
  Ordered: 'Ordered for a warranty claim — not received yet',
  'In Stock': 'Received and held in Replacement Stock — waiting to be fitted',
  Fitted: 'Fitted to the claim bike (free of charge — never billed)',
  Returned: 'Sent back to the supplier / manufacturer',
};

export interface WarrantyItem {
  id: number;
  refNumber: string;
  claimId: number | null;
  claimNumber: string | null;
  bikeId: number;
  plateNumber: string;
  makeModel: string;
  customerId: number;
  customerName: string;
  jobCardId: number | null;
  jobNumber: string | null;
  partId: number | null;
  sku: string;
  partName: string;
  qty: number;
  claimNo: string | null;
  fault: string | null;
  supplierId: number | null;
  supplierName: string | null;
  orderedDate: string | null;
  receivedDate: string | null;
  status: WarrantyStatus;
  closedDate: string | null;
  note: string | null;
  createdBy: string;
  /** Invoice it was fitted on (as a Rs 0.00 warranty line), if any. */
  invoiceId: number | null;
  invoiceNumber: string | null;
}

/** A bike to link a replacement part to. */
export interface WarrantyBikeOption {
  id: number;
  plateNumber: string;
  makeModel: string;
  customerName: string;
}

/** A job card of a bike (to link the claim / fitting to). */
export interface WarrantyJobOption {
  id: number;
  jobNumber: string;
  bikeId: number;
  createdAt: string;
}

/** Fields sent when receiving or editing a replacement stock item by hand. */
export interface WarrantyItemInput {
  bikeId: number;
  jobCardId: number | null;
  partId: number | null;
  sku: string;
  partName: string;
  qty: number;
  claimNo: string;
  fault: string;
  supplierId: number | null;
  receivedDate: string;
  note: string;
}

// ---------------------------------------------------------------- Warranty Claims

export const CLAIM_STATUSES = ['Open', 'Sent', 'Completed', 'Returned', 'Rejected'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_STATUS_HINT: Record<ClaimStatus, string> = {
  Open: 'Claim opened from the job card — not sent yet',
  Sent: 'Claim (and the faulty part) sent to the supplier / manufacturer',
  Completed: 'Claim completed — the replacement is approved / received',
  Returned: 'Bike returned to the customer — claim closed',
  Rejected: 'The supplier / manufacturer rejected the claim',
};

/** The lifecycle dates, in order; setting one moves the claim to that status. */
export const CLAIM_DATES = [
  { key: 'sendDate', label: 'Send Date', status: 'Sent', hint: 'The claim (and the faulty part) went to the supplier / manufacturer.' },
  { key: 'completeDate', label: 'Complete Date', status: 'Completed', hint: 'The claim was completed: the replacement is approved / received.' },
  { key: 'returnDate', label: 'Return Date', status: 'Returned', hint: 'The bike went back to the customer — the claim is closed.' },
] as const;
export type ClaimDateKey = (typeof CLAIM_DATES)[number]['key'];

/** The status a claim's dates put it in (Rejected is set by hand and kept). */
export function claimStatusFor(d: { sendDate: string | null; completeDate: string | null; returnDate: string | null }, rejected = false): ClaimStatus {
  if (rejected) return 'Rejected';
  if (d.returnDate) return 'Returned';
  if (d.completeDate) return 'Completed';
  if (d.sendDate) return 'Sent';
  return 'Open';
}

/**
 * Dates follow the lifecycle: none in the future; Complete needs Send; and each date is on or after the earlier ones.
 * (A Return Date alone is allowed — e.g. the bike goes back while the claim is rejected.) Returns an error or ''.
 */
export function claimDatesError(d: { sendDate: string | null; completeDate: string | null; returnDate: string | null }, today: string): string {
  const list = [d.sendDate, d.completeDate, d.returnDate];
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (!v) continue;
    if (v > today) return `${CLAIM_DATES[i].label} can’t be in the future.`;
    for (let j = 0; j < i; j++) {
      const earlier = list[j];
      if (earlier && earlier > v) return `${CLAIM_DATES[i].label} can’t be before the ${CLAIM_DATES[j].label}.`;
    }
  }
  if (d.completeDate && !d.sendDate) return 'Set the Send Date first.';
  return '';
}

/** One replacement part ordered by a claim. */
export interface ClaimPartInput {
  partId: number | null;
  sku: string;
  partName: string;
  qty: number;
}

/** Sent when a job card is moved to "Warranty". */
export interface OpenClaimInput {
  warrantyNo: string;
  fault: string;
  supplierId: number | null;
  parts: ClaimPartInput[];
  remark: string;
}

export interface ClaimRemark {
  id: number;
  remark: string;
  createdBy: string;
  createdAt: string;
}

export interface WarrantyClaim {
  id: number;
  claimNumber: string;
  jobCardId: number;
  jobNumber: string;
  jobStatus: string;
  bikeId: number;
  plateNumber: string;
  makeModel: string;
  customerId: number;
  customerName: string;
  customerPhone: string;
  warrantyNo: string | null;
  fault: string | null;
  supplierId: number | null;
  supplierName: string | null;
  status: ClaimStatus;
  sendDate: string | null;
  completeDate: string | null;
  returnDate: string | null;
  createdBy: string;
  createdAt: string;
  parts: WarrantyItem[];
  remarks: ClaimRemark[];
}

/** Editable claim fields (the dates drive the status). */
export interface ClaimUpdateInput {
  warrantyNo: string;
  fault: string;
  supplierId: number | null;
  sendDate: string | null;
  completeDate: string | null;
  returnDate: string | null;
  rejected: boolean;
}
