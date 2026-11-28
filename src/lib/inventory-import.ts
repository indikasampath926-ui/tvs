// Shared (browser + server) rules for importing inventory parts from CSV / Excel.

export const IMPORT_COLUMNS = [
  { key: 'sku', label: 'SKU', required: true, aliases: ['sku', 'item no', 'item number', 'item code', 'part no', 'part number', 'code', 'barcode'] },
  { key: 'name', label: 'Part Name', required: true, aliases: ['name', 'part name', 'item name', 'description', 'item', 'product', 'product name'] },
  { key: 'category', label: 'Category', required: false, aliases: ['category', 'type', 'group'] },
  { key: 'costPrice', label: 'Cost Price', required: true, aliases: ['cost', 'cost price', 'buying price', 'purchase price', 'cost (lkr)'] },
  { key: 'sellingPrice', label: 'Selling Price', required: true, aliases: ['selling', 'selling price', 'price', 'sale price', 'retail price', 'mrp', 'selling (lkr)'] },
  { key: 'stock', label: 'Stock Qty', required: false, aliases: ['stock', 'qty', 'quantity', 'stock qty', 'on hand', 'stock quantity'] },
  { key: 'minStock', label: 'Min Stock', required: false, aliases: ['min', 'min stock', 'minimum', 'reorder level', 'min alert', 'min stock alert', 'reorder'] },
  { key: 'warranty', label: 'Warranty', required: false, aliases: ['warranty', 'warranty period', 'guarantee', 'warranty (months)'] },
] as const;

export type ImportKey = (typeof IMPORT_COLUMNS)[number]['key'];

export interface ImportRow {
  sku: string;
  name: string;
  category: string;
  costPrice: number;
  sellingPrice: number;
  stock: number;
  minStock: number;
  /** Free text, e.g. "6 months"; empty = none. */
  warranty: string;
}

export interface CheckedRow {
  line: number; // row number in the file (header = 1)
  row: ImportRow;
  errors: string[];
}

export const MAX_IMPORT_ROWS = 5000;
export const DEFAULT_CATEGORY = 'Other';

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/[_\s]+/g, ' ');

/** Map each import field to its column index using the header row. */
export function mapHeaders(header: unknown[]): { map: Partial<Record<ImportKey, number>>; missing: string[] } {
  const cells = header.map(norm);
  const map: Partial<Record<ImportKey, number>> = {};
  for (const col of IMPORT_COLUMNS) {
    const idx = cells.findIndex((c) => (col.aliases as readonly string[]).includes(c));
    if (idx >= 0) map[col.key] = idx;
  }
  const missing = IMPORT_COLUMNS.filter((c) => c.required && map[c.key] === undefined).map((c) => c.label);
  return { map, missing };
}

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/rs\.?|lkr|,|\s/gi, ''));
  return Number.isFinite(n) ? n : NaN;
}

/** Normalize + validate one data row. */
export function checkRow(cells: unknown[], map: Partial<Record<ImportKey, number>>, line: number): CheckedRow {
  const get = (k: ImportKey) => (map[k] === undefined ? undefined : cells[map[k]!]);
  const errors: string[] = [];
  const str = (k: ImportKey) => String(get(k) ?? '').trim();

  const sku = str('sku').toUpperCase();
  const name = str('name');
  const category = str('category') || DEFAULT_CATEGORY;
  if (!sku) errors.push('SKU is empty');
  else if (sku.length > 40) errors.push('SKU longer than 40 characters');
  if (!name) errors.push('Part name is empty');
  else if (name.length > 150) errors.push('Name longer than 150 characters');
  if (category.length > 60) errors.push('Category longer than 60 characters');
  // A bare number in the Warranty column means months ("6" → "6 months").
  const rawWarranty = str('warranty');
  const warranty = /^\d+$/.test(rawWarranty) ? `${rawWarranty} month${rawWarranty === '1' ? '' : 's'}` : rawWarranty;
  if (warranty.length > 50) errors.push('Warranty longer than 50 characters');

  const money = (k: ImportKey, label: string) => {
    const n = toNumber(get(k));
    if (n === null) {
      errors.push(`${label} is empty`);
      return 0;
    }
    if (Number.isNaN(n) || n < 0) {
      errors.push(`${label} is not a valid amount`);
      return 0;
    }
    return Math.round(n * 100) / 100;
  };
  const count = (k: ImportKey, label: string, fallback: number) => {
    const n = toNumber(get(k));
    if (n === null) return fallback;
    if (Number.isNaN(n) || n < 0 || !Number.isInteger(n)) {
      errors.push(`${label} must be a whole number ≥ 0`);
      return fallback;
    }
    return n;
  };

  const costPrice = money('costPrice', 'Cost price');
  const sellingPrice = money('sellingPrice', 'Selling price');
  const stock = count('stock', 'Stock qty', 0);
  const minStock = count('minStock', 'Min stock', 5);

  return { line, row: { sku, name, category, costPrice, sellingPrice, stock, minStock, warranty }, errors };
}

/** Parse a whole sheet (header + rows). Duplicate SKUs inside the file are flagged. */
export function checkSheet(rows: unknown[][]): { checked: CheckedRow[]; missing: string[] } {
  if (rows.length === 0) return { checked: [], missing: IMPORT_COLUMNS.filter((c) => c.required).map((c) => c.label) };
  const { map, missing } = mapHeaders(rows[0]);
  if (missing.length) return { checked: [], missing };
  const seen = new Map<string, number>();
  const checked = rows.slice(1).map((cells, i) => {
    const r = checkRow(cells, map, i + 2);
    if (r.row.sku) {
      const first = seen.get(r.row.sku);
      if (first) r.errors.push(`Duplicate SKU (also on row ${first})`);
      else seen.set(r.row.sku, r.line);
    }
    return r;
  });
  return { checked, missing: [] };
}

export const TEMPLATE_ROWS: (string | number)[][] = [
  IMPORT_COLUMNS.map((c) => c.label),
  ['OIL-MOT-10W40', 'Motul 5100 10W-40 4T Semi-Synthetic (1L)', 'Engine Oil', 2850, 3600, 18, 6, 'No warranty'],
  ['BRK-PAD-NS200', 'Bajaj Pulsar NS200 Front Disc Brake Pads', 'Brakes', 1100, 1650, 3, 5, '6 months'],
  ['BAT-EXIDE-12V5', 'Exide 12V 5Ah Maintenance-Free Battery', 'Electrical', 7200, 9500, 4, 2, '1 year'],
];
