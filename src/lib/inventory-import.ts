// Shared (browser + server) rules for importing inventory parts from CSV / Excel.

export const IMPORT_COLUMNS = [
  { key: 'sku', label: 'SKU', required: true, aliases: ['sku', 'item no', 'item number', 'item code', 'part no', 'part number', 'part numbers', 'part nos', 'part #', 'part code', 'code', 'barcode'] },
  { key: 'name', label: 'Part Name', required: false, aliases: ['name', 'part name', 'item name', 'description', 'part description', 'part decription', 'item description', 'item', 'product', 'product name'] },
  { key: 'category', label: 'Category', required: false, aliases: ['category', 'type', 'group'] },
  { key: 'costPrice', label: 'Cost Price', required: false, aliases: ['cost', 'cost price', 'buying price', 'purchase price', 'cost (lkr)'] },
  { key: 'sellingPrice', label: 'Selling Price', required: false, aliases: ['new mrp', 'new price', 'new selling price', 'new retail price', 'new rate', 'selling', 'selling price', 'price', 'sale price', 'retail price', 'mrp', 'selling (lkr)'] },
  { key: 'stock', label: 'Stock Qty', required: false, aliases: ['stock', 'qty', 'quantity', 'stock qty', 'on hand', 'stock quantity'] },
  { key: 'minStock', label: 'Min Stock', required: false, aliases: ['min', 'min stock', 'minimum', 'reorder level', 'min alert', 'min stock alert', 'reorder'] },
  { key: 'warranty', label: 'Warranty', required: false, aliases: ['warranty', 'warranty period', 'guarantee', 'warranty (months)'] },
] as const;

export type ImportKey = (typeof IMPORT_COLUMNS)[number]['key'];
/** Which file column (index) each field is read from. Only SKU must be mapped; any other combination is allowed. */
export type ColumnMap = Partial<Record<ImportKey, number>>;

/** Fields a new part must have — a SKU not yet in inventory is only created when the file gives all of them. */
export const NEW_PART_FIELDS = ['name', 'costPrice', 'sellingPrice'] as const satisfies readonly ImportKey[];

/**
 * One row of the file. A field is null when its column is not mapped or its cell is empty: for a part already in inventory
 * that value is left unchanged; for a new part the defaults apply (Category "Other", Stock 0, Min Stock 5, no warranty).
 */
export interface ImportRow {
  sku: string;
  name: string | null;
  category: string | null;
  costPrice: number | null;
  sellingPrice: number | null;
  stock: number | null;
  minStock: number | null;
  /** Free text, e.g. "6 months". */
  warranty: string | null;
}

export interface CheckedRow {
  line: number; // row number in the file (header = 1)
  row: ImportRow;
  errors: string[];
}

/** What the import does with a row. */
export type RowAction = 'create' | 'update' | 'unchanged' | 'not-found' | 'error';

/** Most rows one file may hold (a full catalogue of 13,000+ parts fits). */
export const MAX_IMPORT_ROWS = 50_000;
/** Rows sent to the server per request — keeps each request small (Vercel caps a request at 4.5 MB) and quick. */
export const IMPORT_BATCH_ROWS = 2000;
export const DEFAULT_CATEGORY = 'Other';
export const DEFAULT_MIN_STOCK = 5;

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\./g, '').replace(/[_\s]+/g, ' ').trim();
export const labelOf = (k: ImportKey) => IMPORT_COLUMNS.find((c) => c.key === k)!.label;

/** Guess the column of each field from the header row (flexible names, e.g. "Item No", "Qty", "Price"). */
export function mapHeaders(header: unknown[]): { map: ColumnMap; missing: string[] } {
  const cells = header.map(norm);
  const map: ColumnMap = {};
  const used = new Set<number>();
  for (const col of IMPORT_COLUMNS) {
    // Earlier names win (e.g. "New MRP" over "MRP"), whichever column comes first in the file.
    for (const alias of col.aliases as readonly string[]) {
      const idx = cells.findIndex((c, i) => !used.has(i) && c === alias);
      if (idx >= 0) {
        map[col.key] = idx;
        used.add(idx);
        break;
      }
    }
  }
  return { map, missing: map.sku === undefined ? ['SKU'] : [] };
}

/**
 * The header row: the first of the top rows that has a SKU / Part Number column — a supplier price list often starts
 * with title lines (company name, "price list as at …") above the column names. 0 when none is found.
 */
export function findHeaderRow(rows: unknown[][], scan = 30): number {
  const n = Math.min(rows.length, scan);
  for (let i = 0; i < n; i++) if (mapHeaders(rows[i] ?? []).map.sku !== undefined) return i;
  return 0;
}

/** The mapped fields, in the standard column order. */
export const mappedFields = (map: ColumnMap): ImportKey[] => IMPORT_COLUMNS.map((c) => c.key).filter((k) => map[k] !== undefined);

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const t = String(v).trim();
  if (!t) return null;
  const n = Number(t.replace(/rs\.?|lkr|,|\s/gi, ''));
  return Number.isFinite(n) ? n : NaN;
}

/** Normalize + validate one data row — only the mapped columns are read; empty cells become null (no change). */
export function checkRow(cells: unknown[], map: ColumnMap, line: number): CheckedRow {
  const get = (k: ImportKey) => (map[k] === undefined ? undefined : cells[map[k]!]);
  const errors: string[] = [];
  const str = (k: ImportKey) => {
    const v = String(get(k) ?? '').trim();
    return v || null;
  };

  const sku = (str('sku') ?? '').toUpperCase();
  if (!sku) errors.push('SKU is empty');
  else if (sku.length > 40) errors.push('SKU longer than 40 characters');
  const name = str('name');
  if (name && name.length > 150) errors.push('Name longer than 150 characters');
  const category = str('category');
  if (category && category.length > 60) errors.push('Category longer than 60 characters');
  // A bare number in the Warranty column means months ("6" → "6 months").
  const rawWarranty = str('warranty');
  const warranty = rawWarranty && /^\d+$/.test(rawWarranty) ? `${rawWarranty} month${rawWarranty === '1' ? '' : 's'}` : rawWarranty;
  if (warranty && warranty.length > 50) errors.push('Warranty longer than 50 characters');

  const money = (k: ImportKey, label: string) => {
    const n = toNumber(get(k));
    if (n === null) return null;
    if (Number.isNaN(n) || n < 0) {
      errors.push(`${label} is not a valid amount`);
      return null;
    }
    return Math.round(n * 100) / 100;
  };
  const count = (k: ImportKey, label: string) => {
    const n = toNumber(get(k));
    if (n === null) return null;
    if (Number.isNaN(n) || n < 0 || !Number.isInteger(n)) {
      errors.push(`${label} must be a whole number ≥ 0`);
      return null;
    }
    return n;
  };

  const row: ImportRow = {
    sku,
    name,
    category,
    costPrice: money('costPrice', 'Cost price'),
    sellingPrice: money('sellingPrice', 'Selling price'),
    stock: count('stock', 'Stock qty'),
    minStock: count('minStock', 'Min stock'),
    warranty,
  };
  return { line, row, errors };
}

/**
 * Decide what happens to a valid row: a SKU in inventory is updated (only its non-empty mapped values; "unchanged" if none);
 * a new SKU is created when it has every NEW_PART_FIELDS value. If one of those columns is not mapped at all the row is
 * "not-found" (skipped — the file only updates existing parts); if it is mapped but empty, that is an error.
 */
export function planRow(row: ImportRow, exists: boolean, fields: readonly ImportKey[]): { action: RowAction; errors: string[] } {
  if (exists) {
    const changes = fields.some((k) => k !== 'sku' && row[k] !== null);
    return { action: changes ? 'update' : 'unchanged', errors: [] };
  }
  const empty = NEW_PART_FIELDS.filter((k) => row[k] === null);
  if (!empty.length) return { action: 'create', errors: [] };
  const mappedButEmpty = empty.filter((k) => fields.includes(k));
  if (mappedButEmpty.length && mappedButEmpty.length === empty.length)
    return { action: 'error', errors: mappedButEmpty.map((k) => `${labelOf(k)} is empty (needed for a new part)`) };
  return { action: 'not-found', errors: [] };
}

/**
 * Read a whole sheet (header + rows) with a column map (default: guessed from the header). Duplicate SKUs are flagged.
 * `headerLine` is the file row the header is on (rows above it were title lines), so row numbers match the file.
 */
export function checkSheet(rows: unknown[][], columnMap?: ColumnMap, headerLine = 1): { checked: CheckedRow[]; missing: string[]; map: ColumnMap } {
  if (rows.length === 0) return { checked: [], missing: ['SKU'], map: {} };
  const map = columnMap ?? mapHeaders(rows[0]).map;
  if (map.sku === undefined) return { checked: [], missing: ['SKU'], map };
  const seen = new Map<string, number>();
  const checked = rows
    .slice(1)
    .map((cells, i) => ({ cells, line: i + headerLine + 1 }))
    // Fully empty lines (e.g. at the end of a sheet) are ignored.
    .filter(({ cells }) => cells.some((c) => String(c ?? '').trim() !== ''))
    .map(({ cells, line }) => {
      const r = checkRow(cells, map, line);
      if (r.row.sku) {
        const first = seen.get(r.row.sku);
        if (first) r.errors.push(`Duplicate SKU (also on row ${first})`);
        else seen.set(r.row.sku, r.line);
      }
      return r;
    });
  return { checked, missing: [], map };
}

export const TEMPLATE_ROWS: (string | number)[][] = [
  IMPORT_COLUMNS.map((c) => c.label),
  ['OIL-MOT-10W40', 'Motul 5100 10W-40 4T Semi-Synthetic (1L)', 'Engine Oil', 2850, 3600, 18, 6, 'No warranty'],
  ['BRK-PAD-NS200', 'Bajaj Pulsar NS200 Front Disc Brake Pads', 'Brakes', 1100, 1650, 3, 5, '6 months'],
  ['BAT-EXIDE-12V5', 'Exide 12V 5Ah Maintenance-Free Battery', 'Electrical', 7200, 9500, 4, 2, '1 year'],
];
