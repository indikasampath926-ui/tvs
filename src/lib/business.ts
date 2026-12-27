import { GARAGE } from './config';

/** Settings → Business Profile: the shop details printed on invoices, quotations and shared messages. */
export interface BusinessProfile {
  name: string;
  address: string;
  phone: string;
  email: string;
  /** Short name used in "Thank you for servicing with …" and the menu. */
  shortName: string;
  /** Changes whenever the logo is replaced (cache-busts its URL); null = no logo. */
  logoVersion: string | null;
}

/** Used until an Admin saves a Business Profile (or if the table is not migrated yet). */
export const DEFAULT_BUSINESS: BusinessProfile = {
  name: GARAGE.name,
  address: GARAGE.address,
  phone: GARAGE.phone,
  email: '',
  shortName: GARAGE.shortName,
  logoVersion: null,
};

/** Logo: PNG or JPG, stored in the database (one request per upload — Vercel caps a request at 4.5 MB). */
export const LOGO_TYPES = ['image/png', 'image/jpeg'];
export const MAX_LOGO_BYTES = 1024 * 1024;

/** The logo's URL (no file extension, so the sign-in check runs), or null when there is none. */
export function businessLogoUrl(b: BusinessProfile): string | null {
  return b.logoVersion ? `/api/business-logo?v=${b.logoVersion}` : null;
}

export const BUSINESS_LIMITS = { name: 120, address: 255, phone: 60, email: 120 } as const;

/** "Address • Tel: 045 … • info@shop.lk" — empty parts are left out. */
export function businessContactLine(b: BusinessProfile): string {
  return [b.address, b.phone && `Tel: ${b.phone}`, b.email].filter(Boolean).join(' • ');
}
