import { cache } from 'react';
import { query } from './db';
import { DEFAULT_BUSINESS, type BusinessProfile } from './business';

/** The saved Business Profile (one row, id = 1); the built-in details where nothing is saved yet. */
export const getBusinessProfile = cache(async (): Promise<BusinessProfile> => {
  try {
    const [row] = await query<{ name: string; address: string; phone: string; email: string | null; logoTs: number | null }>(
      'SELECT name, address, phone, email, IF(logo_mime IS NULL, NULL, UNIX_TIMESTAMP(logo_updated_at)) AS logoTs FROM business_profile WHERE id = 1',
    );
    if (!row) return DEFAULT_BUSINESS;
    return {
      ...DEFAULT_BUSINESS,
      name: row.name || DEFAULT_BUSINESS.name,
      address: row.address ?? '',
      phone: row.phone ?? '',
      email: row.email ?? '',
      logoVersion: row.logoTs ? String(Math.round(Number(row.logoTs))) : null,
    };
  } catch (err) {
    // Table not migrated yet on this database: keep working with the built-in details.
    if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE') return DEFAULT_BUSINESS;
    throw err;
  }
});
