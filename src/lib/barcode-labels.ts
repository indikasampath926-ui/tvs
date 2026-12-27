// Spare part barcode labels: label sizes and the printable page (browser only — printed from a hidden frame).
import { barcodeProblem, code128Svg } from './barcode';
import { formatLKR } from './format';

/** sessionStorage: parts (id + copies) sent from Retail Stock to the Barcode Labels tab. */
export const LABEL_QUEUE_KEY = 'motocare.barcode-labels';

export interface LabelLayout {
  key: string;
  label: string;
  /** Label size (mm). */
  w: number;
  h: number;
  /** Sticker sheets: labels across / down an A4 page and the sheet's margins and gaps (mm). Rolls print one label a page. */
  sheet?: { cols: number; rows: number; top: number; left: number; gapX: number; gapY: number };
}

export const LABEL_LAYOUTS: LabelLayout[] = [
  { key: 'roll-50x25', label: 'Label printer — 50 × 25 mm', w: 50, h: 25 },
  { key: 'roll-38x25', label: 'Label printer — 38 × 25 mm', w: 38, h: 25 },
  { key: 'roll-58x40', label: 'Label printer — 58 × 40 mm', w: 58, h: 40 },
  { key: 'a4-21', label: 'A4 sticker sheet — 21 labels (63.5 × 38.1 mm)', w: 63.5, h: 38.1, sheet: { cols: 3, rows: 7, top: 15.1, left: 7.2, gapX: 2.5, gapY: 0 } },
  { key: 'a4-40', label: 'A4 sticker sheet — 40 labels (48.5 × 25.4 mm)', w: 48.5, h: 25.4, sheet: { cols: 4, rows: 10, top: 21.5, left: 8, gapX: 0, gapY: 0 } },
  { key: 'a4-65', label: 'A4 sticker sheet — 65 labels (38.1 × 21.2 mm)', w: 38.1, h: 21.2, sheet: { cols: 5, rows: 13, top: 10.7, left: 4.7, gapX: 2.5, gapY: 0 } },
];

export interface LabelOptions {
  layout: string;
  showShop: boolean;
  showName: boolean;
  showPrice: boolean;
  /** Sticker sheets: labels already used on the first sheet (printing starts after them). */
  skip: number;
}

export const DEFAULT_LABEL_OPTIONS: LabelOptions = { layout: 'roll-50x25', showShop: true, showName: true, showPrice: true, skip: 0 };

export interface LabelItem {
  sku: string;
  name: string;
  price: number;
  copies: number;
}

export const layoutFor = (key: string) => LABEL_LAYOUTS.find((l) => l.key === key) ?? LABEL_LAYOUTS[0];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** One label's inner HTML (also used for the on-screen preview). */
export function labelHtml(item: Pick<LabelItem, 'sku' | 'name' | 'price'>, o: LabelOptions, shop: string): string {
  const bad = barcodeProblem(item.sku);
  return [
    o.showShop && shop ? `<div class="shop">${esc(shop)}</div>` : '',
    o.showName ? `<div class="name">${esc(item.name)}</div>` : '',
    bad ? `<div class="bars bad">No barcode: ${esc(bad)}</div>` : `<div class="bars">${code128Svg(item.sku)}</div>`,
    `<div class="foot"><span class="sku">${esc(item.sku)}</span>${o.showPrice ? `<span class="price">${esc(formatLKR(item.price))}</span>` : ''}</div>`,
  ].join('');
}

/** Font size (pt) that suits the label's size. */
const fontPt = (l: LabelLayout) => Math.max(5.5, Math.min(10, Math.min(l.h, l.w * 0.6) * 0.28));

/** Styles for a label box (`.lbl`), shared by the print page and the preview. */
export function labelCss(l: LabelLayout): string {
  const f = fontPt(l);
  return `
.lbl { box-sizing: border-box; width: ${l.w}mm; height: ${l.h}mm; padding: 1.2mm 1.8mm; overflow: hidden; display: flex; flex-direction: column;
  font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; text-align: center; line-height: 1.15; }
.lbl .shop { font-size: ${(f * 0.8).toFixed(1)}pt; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lbl .name { font-size: ${f.toFixed(1)}pt; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lbl .bars { flex: 1 1 auto; min-height: 5mm; margin: 0.6mm 0 0.3mm; }
.lbl .bars svg { display: block; width: 100%; height: 100%; }
.lbl .bars.bad { display: flex; align-items: center; justify-content: center; font-size: ${(f * 0.8).toFixed(1)}pt; border: 0.3mm dashed #000; }
.lbl .foot { display: flex; justify-content: space-between; gap: 1mm; font-size: ${f.toFixed(1)}pt; white-space: nowrap; }
.lbl .foot .sku { font-family: 'Courier New', monospace; font-weight: 700; letter-spacing: 0.3pt; }
.lbl .foot .price { font-weight: 700; }
.lbl .foot:has(.sku:only-child) { justify-content: center; }`;
}

/** The whole print page: every label repeated by its copies, laid out for the chosen roll or sticker sheet. */
export function labelsDocument(items: LabelItem[], o: LabelOptions, shop: string): string {
  const l = layoutFor(o.layout);
  const labels = items.flatMap((i) => Array.from({ length: Math.max(0, Math.floor(i.copies)) }, () => labelHtml(i, o, shop)));
  let body: string;
  let page: string;
  if (l.sheet) {
    const s = l.sheet;
    const per = s.cols * s.rows;
    const cells = [...Array.from({ length: Math.max(0, Math.min(o.skip, per - 1)) }, () => ''), ...labels];
    const sheets: string[] = [];
    for (let i = 0; i < cells.length; i += per)
      sheets.push(`<div class="sheet">${cells.slice(i, i + per).map((c) => (c ? `<div class="lbl">${c}</div>` : '<div class="lbl blank"></div>')).join('')}</div>`);
    body = sheets.join('');
    page = `@page { size: A4 portrait; margin: 0; }
.sheet { box-sizing: border-box; width: 210mm; height: 297mm; padding: ${s.top}mm 0 0 ${s.left}mm; display: grid;
  grid-template-columns: repeat(${s.cols}, ${l.w}mm); grid-auto-rows: ${l.h}mm; column-gap: ${s.gapX}mm; row-gap: ${s.gapY}mm;
  align-content: start; page-break-after: always; break-after: page; overflow: hidden; }
.sheet:last-child { page-break-after: auto; break-after: auto; }`;
  } else {
    body = labels.map((c) => `<div class="lbl roll">${c}</div>`).join('');
    page = `@page { size: ${l.w}mm ${l.h}mm; margin: 0; }
.lbl.roll { page-break-after: always; break-after: page; }
.lbl.roll:last-child { page-break-after: auto; break-after: auto; }`;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Barcode labels</title><style>
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #fff; }
${page}
${labelCss(l)}
</style></head><body>${body}</body></html>`;
}

/** Prints the labels from a hidden frame, so only the labels are on the paper (sized for the label, not the app page). */
export function printLabels(items: LabelItem[], o: LabelOptions, shop: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const win = frame.contentWindow!;
  const done = () => setTimeout(() => frame.remove(), 500);
  win.document.open();
  win.document.write(labelsDocument(items, o, shop));
  win.document.close();
  // Let the frame lay out before the print dialog opens.
  setTimeout(() => {
    win.addEventListener('afterprint', done);
    win.focus();
    win.print();
    // Browsers that block in print() return once the dialog closes; afterprint may never fire in some.
    setTimeout(done, 60_000);
  }, 250);
}
