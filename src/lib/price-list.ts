// Shared (browser + server): reference images attached to a Spare Parts price list update.

/** Picture types accepted as a reference image. */
export const PRICE_LIST_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** Images per price list update. */
export const MAX_PRICE_LIST_IMAGES = 5;
/** Size of one stored image (after the browser shrinks a large photo); one image is sent per request (Vercel caps a request at 4.5 MB). */
export const MAX_PRICE_LIST_IMAGE_BYTES = 3 * 1024 * 1024;

export type PriceListImportStatus = 'In progress' | 'Done' | 'Incomplete';

export interface PriceListImage {
  id: number;
  fileName: string;
  size: number;
}

export interface PriceListImport {
  id: number;
  fileName: string;
  columns: string;
  note: string | null;
  added: number;
  updated: number;
  /** 'In progress' that is no longer running = the browser closed before the import finished. */
  status: PriceListImportStatus;
  importedBy: string;
  importedAt: string;
  images: PriceListImage[];
}

/** Where the browser loads an image from (signed-in users with Spare Parts access only). */
export const priceListImageUrl = (imageId: number) => `/api/price-list-images/${imageId}`;
