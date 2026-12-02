/**
 * Sri Lankan registration plates.
 *  - Current, with province:  WP BAA-4821   (province + 2–3 letters + 4 digits)
 *  - Current, no province:    CAB-1234      (2–3 letters + 4 digits)
 *  - Old, numbers only:       12-3456 / 251-1234
 */
export const PROVINCES = ['WP', 'CP', 'SP', 'NP', 'EP', 'NW', 'NC', 'UV', 'SG'] as const;

export const PLATE_HINT = 'Format: WP BAA-4821, CAB-1234 or 12-3456';
export const PLATE_PLACEHOLDER = 'e.g. WP BAA-4821';

const PLATE_RE = new RegExp(`^(?:(?:${PROVINCES.join('|')}) )?[A-Z]{2,3}-\\d{4}$|^\\d{2,3}-\\d{4}$`);

/** HTML `pattern` attribute (browsers match it against the whole value, case-sensitively). */
export const PLATE_PATTERN = `(?:(?:${PROVINCES.join('|')}) )?[A-Z]{2,3}-[0-9]{4}|[0-9]{2,3}-[0-9]{4}`;

/**
 * Tidy whatever was typed into the standard form — "wpbaa4821", "WP-BAA 4821" → "WP BAA-4821".
 * Text that can't be recognised is returned upper-cased and trimmed, unchanged otherwise.
 */
export function formatPlate(raw: string): string {
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let m = compact.match(/^([A-Z]{4,5})(\d{4})$/);
  if (m && (PROVINCES as readonly string[]).includes(m[1].slice(0, 2))) return `${m[1].slice(0, 2)} ${m[1].slice(2)}-${m[2]}`;
  m = compact.match(/^([A-Z]{2,3})(\d{4})$/);
  if (m) return `${m[1]}-${m[2]}`;
  m = compact.match(/^(\d{2,3})(\d{4})$/);
  if (m) return `${m[1]}-${m[2]}`;
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function isValidPlate(plate: string): boolean {
  return PLATE_RE.test(plate);
}
