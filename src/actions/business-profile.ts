'use server';

import { requirePermission } from '@/lib/session';
import { execute, logActivity } from '@/lib/db';
import { UserError, runAction, text } from '@/lib/action-utils';
import { BUSINESS_LIMITS, DEFAULT_BUSINESS, LOGO_TYPES, MAX_LOGO_BYTES } from '@/lib/business';

export interface BusinessProfileInput {
  name: string;
  address: string;
  phone: string;
  email: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Settings → Business Profile. Admin only: these details go on every invoice and quotation. */
export async function updateBusinessProfile(input: BusinessProfileInput) {
  return runAction(async () => {
    const user = await requirePermission('settings', 'edit');
    if (user.role !== 'Admin') throw new UserError('Only an Admin can change the Business Profile.');
    const name = text(input?.name, 'Business Name', { required: true, max: BUSINESS_LIMITS.name });
    const address = text(input?.address, 'Address', { max: BUSINESS_LIMITS.address });
    const phone = text(input?.phone, 'Contact Number', { max: BUSINESS_LIMITS.phone });
    const email = text(input?.email, 'Email', { max: BUSINESS_LIMITS.email });
    if (phone && !/^[0-9+()\-\s/]{6,}$/.test(phone)) throw new UserError('Contact Number may contain only digits, spaces, +, -, ( ) and /.');
    if (email && !EMAIL.test(email)) throw new UserError('Enter a valid email address (e.g. info@shop.lk).');
    try {
      await execute(
        `INSERT INTO business_profile (id, name, address, phone, email, updated_by) VALUES (1, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), address = VALUES(address), phone = VALUES(phone), email = VALUES(email),
           updated_by = VALUES(updated_by), updated_at = CURRENT_TIMESTAMP`,
        [name, address, phone, email || null, user.name],
      );
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE')
        throw new UserError('The Business Profile table is not set up on this database yet — run the database migration.');
      throw err;
    }
    await logActivity(undefined, 'Settings', `Updated the Business Profile ("${name}")`);
    return 'Business Profile saved — new invoices and quotations show these details';
  });
}

/** Checks the first bytes, so a renamed file of another type is refused. */
function looksLikeImage(mime: string, b: Uint8Array) {
  const at = (sig: number[]) => sig.every((v, i) => b[i] === v);
  if (mime === 'image/png') return at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (mime === 'image/jpeg') return at([0xff, 0xd8, 0xff]);
  return false;
}

async function requireAdmin() {
  const user = await requirePermission('settings', 'edit');
  if (user.role !== 'Admin') throw new UserError('Only an Admin can change the Business Profile.');
  return user;
}

/** Settings → Business Profile → Logo: one PNG / JPG, shown in the invoice and quotation header. */
export async function uploadBusinessLogo(form: FormData) {
  return runAction(async () => {
    const user = await requireAdmin();
    const file = form.get('logo');
    if (!(file instanceof File) || file.size === 0) throw new UserError('Choose a logo image to upload.');
    const mime = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
    if (!LOGO_TYPES.includes(mime)) throw new UserError('The logo must be a PNG or JPG image.');
    if (file.size > MAX_LOGO_BYTES) throw new UserError(`The logo is too large — at most ${MAX_LOGO_BYTES / 1024 / 1024} MB.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!looksLikeImage(mime, bytes)) throw new UserError('That file is not a valid PNG or JPG image.');
    const name = (file.name || 'logo').slice(0, 200);
    try {
      // No profile saved yet: start one with the built-in details, so the logo has a row to live in.
      await execute(
        `INSERT INTO business_profile (id, name, address, phone, email, logo, logo_mime, logo_name, logo_updated_at, updated_by)
         VALUES (1, ?, ?, ?, NULL, ?, ?, ?, NOW(), ?)
         ON DUPLICATE KEY UPDATE logo = VALUES(logo), logo_mime = VALUES(logo_mime), logo_name = VALUES(logo_name),
           logo_updated_at = NOW(), updated_by = VALUES(updated_by), updated_at = CURRENT_TIMESTAMP`,
        [DEFAULT_BUSINESS.name, DEFAULT_BUSINESS.address, DEFAULT_BUSINESS.phone, Buffer.from(bytes), mime, name, user.name],
      );
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE' || (err as { code?: string }).code === 'ER_BAD_FIELD_ERROR')
        throw new UserError('The Business Profile table is not set up on this database yet — run the database migration.');
      throw err;
    }
    await logActivity(undefined, 'Settings', `Uploaded a new business logo ("${name}")`);
    return 'Logo uploaded — it now shows on invoices and quotations';
  });
}

export async function removeBusinessLogo() {
  return runAction(async () => {
    await requireAdmin();
    await execute('UPDATE business_profile SET logo = NULL, logo_mime = NULL, logo_name = NULL, logo_updated_at = NULL WHERE id = 1');
    await logActivity(undefined, 'Settings', 'Removed the business logo');
    return 'Logo removed';
  });
}
