import type { InvoiceWarrantyPart } from './types';
import type { WarrantyItem } from './warranty-stock';

/** A Replacement Stock part offered on the invoice form: reserved for this bike, or already on this invoice. */
export interface WarrantyOption {
  id: number;
  refNumber: string;
  /** Catalog part it matches (to find the same item in Retail Stock). */
  partId: number | null;
  sku: string;
  partName: string;
  qty: number;
  claimNumber: string | null;
  warrantyNo: string | null;
  /** Already fitted on the invoice being updated. */
  onInvoice: boolean;
}

/** Parts offered for this bike: the invoice's own warranty parts first, then what is In Stock for the bike. */
export function warrantyOptions(stock: WarrantyItem[], bikeId: number | null, included: InvoiceWarrantyPart[] = []): WarrantyOption[] {
  const own = included.map((p) => ({ ...p, onInvoice: true }));
  const free = stock
    .filter((w) => w.bikeId === bikeId && w.status === 'In Stock' && !own.some((o) => o.id === w.id))
    .map((w) => ({
      id: w.id,
      refNumber: w.refNumber,
      partId: w.partId,
      sku: w.sku,
      partName: w.partName,
      qty: w.qty,
      claimNumber: w.claimNumber,
      warrantyNo: w.claimNo,
      onInvoice: false,
    }));
  return [...own, ...free];
}
