export type PaperSize = 'A4' | 'A5';

const MARGINS: Record<PaperSize, string> = { A4: '12mm', A5: '8mm' };

/** Prints the open document (#printable-area) on the given paper size; `onDone` runs once the print dialog closes. */
export function printDocument(size: PaperSize = 'A4', onDone?: () => void) {
  const style = document.createElement('style');
  style.textContent = `@media print { @page { size: ${size} portrait; margin: ${MARGINS[size]}; } }`;
  document.head.appendChild(style);
  const cleanup = () => {
    style.remove();
    window.removeEventListener('afterprint', cleanup);
    // After the print dialog closes (printed or cancelled) — e.g. close the invoice window.
    if (onDone) setTimeout(onDone, 0);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
