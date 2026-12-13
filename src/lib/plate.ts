/**
 * Sri Lankan registration plates.
 *  - Current, with province:  WP BAA-4821   (province + 2–3 letters + 4 digits)
 *  - Current, no province:    CAB-1234      (2–3 letters + 4 digits)
 *  - Old, numbers only:       12-3456 / 251-1234
 *  - Not registered yet:       UNREG MD2A11CZ5LCA12345  (any number the shop uses: chassis no, temporary no …)
 */
export const PROVINCES = ['WP', 'CP', 'SP', 'NP', 'EP', 'NW', 'NC', 'UV', 'SG'] as const;

export const PLATE_HINT = 'Format: WP BAA-4821, CAB-1234 or 12-3456 (or tick Unregistered)';

/** Unregistered bikes are saved as "UNREG <number>" so they stay unique and searchable like any plate. */
export const UNREG_PREFIX = 'UNREG';
/** Up to 19 characters after "UNREG " (the plate column holds 25). */
export const UNREG_MAX = 19;
export const isUnregistered = (plate: string) => plate.toUpperCase().startsWith(`${UNREG_PREFIX} `);
/** "md2a 11cz5" → "MD2A 11CZ5": letters, numbers, dash, slash and single spaces. */
export const tidyUnreg = (raw: string) =>
  raw
    .toUpperCase()
    .replace(/[^A-Z0-9/ -]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^ /, '')
    .slice(0, UNREG_MAX);
export const PLATE_PLACEHOLDER = 'e.g. WP BAA-4821';

const PLATE_RE = new RegExp(`^(?:(?:${PROVINCES.join('|')}) )?[A-Z]{2,3}-\\d{4}$|^\\d{2,3}-\\d{4}$`);

/** HTML `pattern` attribute (browsers match it against the whole value, case-sensitively). */
export const PLATE_PATTERN = `(?:(?:${PROVINCES.join('|')}) )?[A-Z]{2,3}-[0-9]{4}|[0-9]{2,3}-[0-9]{4}`;

/**
 * Tidy whatever was typed into the standard form — "wpbaa4821", "WP-BAA 4821" → "WP BAA-4821".
 * Text that can't be recognised is returned upper-cased and trimmed, unchanged otherwise.
 */
export function formatPlate(raw: string): string {
  const unreg = raw.trim().match(/^UNREG\b[\s:-]*(.*)$/i);
  if (unreg) return `${UNREG_PREFIX} ${tidyUnreg(unreg[1]).trim()}`;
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
  if (isUnregistered(plate)) return /^UNREG [A-Z0-9][A-Z0-9/ -]*$/.test(plate) && plate.length <= UNREG_PREFIX.length + 1 + UNREG_MAX;
  return PLATE_RE.test(plate);
}
