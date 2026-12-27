// Code 128 barcodes for spare part labels (shared: browser + tests). The barcode holds the part's SKU, so any
// USB / Bluetooth scanner (which types the code and presses Enter) finds the part in every part search.

/** Bar/space widths of Code 128 symbols 0–105 (6 elements, 11 modules each) and the stop symbol (106, 13 modules). */
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
export const CODE128_PATTERNS: readonly string[] = PATTERNS;

const START_B = 104;
const START_C = 105;
const CODE_B = 100; // switch to set B (from C)
const CODE_C = 99; // switch to set C (from B)
const STOP = 106;
/** Blank modules each side, so the scanner can find the code's edges. */
export const QUIET_ZONE = 10;

/** Why a text can't be printed as a barcode, or null if it can (Code 128 set B: printable ASCII only). */
export function barcodeProblem(text: string): string | null {
  if (!text) return 'The SKU is empty.';
  if (text.length > 40) return 'The SKU is too long for a label barcode (40 characters at most).';
  const bad = [...text].find((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) > 126);
  return bad ? `"${bad}" can't be put in a barcode — use letters, digits and common symbols only.` : null;
}

const isDigit = (s: string, i: number) => s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57;
const digitRun = (s: string, i: number) => {
  let j = i;
  while (j < s.length && isDigit(s, j)) j++;
  return j - i;
};

/**
 * The Code 128 symbol values for `text` (start, data, checksum, stop). Uses set B, and set C (two digits per symbol)
 * for long runs of digits, which keeps the barcode short enough for small labels.
 */
export function code128Values(text: string): number[] {
  const problem = barcodeProblem(text);
  if (problem) throw new Error(problem);
  const out: number[] = [];
  let set: 'B' | 'C';
  let i = 0;
  const lead = digitRun(text, 0);
  if (lead === text.length ? lead >= 2 && lead % 2 === 0 : lead >= 4) {
    set = 'C';
    out.push(START_C);
  } else {
    set = 'B';
    out.push(START_B);
  }
  while (i < text.length) {
    if (set === 'C') {
      if (digitRun(text, i) >= 2) {
        out.push(Number(text.slice(i, i + 2)));
        i += 2;
        continue;
      }
      out.push(CODE_B);
      set = 'B';
      continue;
    }
    // Set B: switch to C for 6+ digits mid-code, or 4+ digits that end the code (an even number of them, from here).
    const run = digitRun(text, i);
    const tail = i + run === text.length;
    if (run >= 6 || (tail && run >= 4)) {
      // An odd run: one digit stays in set B first so the rest pairs up in set C.
      if (run % 2 === 1) {
        out.push(text.charCodeAt(i) - 32);
        i++;
      }
      out.push(CODE_C);
      set = 'C';
      continue;
    }
    out.push(text.charCodeAt(i) - 32);
    i++;
  }
  const check = out.reduce((sum, v, k) => sum + v * (k === 0 ? 1 : k), 0) % 103;
  out.push(check, STOP);
  return out;
}

/** The bar/space widths (in modules, starting with a bar), quiet zones not included. */
export function code128Widths(text: string): number[] {
  return code128Values(text).flatMap((v) => [...PATTERNS[v]].map(Number));
}

/** The barcode as bars: x and width in modules; `width` includes the quiet zones. */
export function code128Bars(text: string): { bars: { x: number; w: number }[]; width: number } {
  const widths = code128Widths(text);
  const bars: { x: number; w: number }[] = [];
  let x = QUIET_ZONE;
  widths.forEach((w, k) => {
    if (k % 2 === 0) bars.push({ x, w });
    x += w;
  });
  return { bars, width: x + QUIET_ZONE };
}

/** A standalone SVG of the barcode (bars only), stretched to fill its box: size it with CSS. */
export function code128Svg(text: string, height = 40): string {
  const { bars, width } = code128Bars(text);
  const rects = bars.map((b) => `<rect x="${b.x}" y="0" width="${b.w}" height="${height}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000">${rects}</svg>`;
}
