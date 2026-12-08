import { formatLKR } from '@/lib/format';

/** One row of the part-wise Sold Parts view. */
export interface PartRow {
  key: string;
  name: string;
  sku: string;
  category: string;
  /** Number of sales (bills) the part was on. */
  bills: number;
  qty: number;
  value: number;
  /** Stock on hand now (null if the part no longer exists). */
  stock: number | null;
}

/** A4 stock-taking sheet of the part-wise view, with a blank "Counted" box per part. */
export async function downloadSoldPartsPdf(rows: PartRow[], opts: { period: string; filters: string; fileDate: string }) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const cols = [
    { key: '#', w: 8, right: false },
    { key: 'Part', w: 64, right: false },
    { key: 'SKU', w: 34, right: false },
    { key: 'Bills', w: 12, right: true },
    { key: 'Qty Sold', w: 16, right: true },
    { key: 'Value', w: 24, right: true },
    { key: 'Stock Now', w: 16, right: true },
  ];
  const used = cols.reduce((s, c) => s + c.w, 0);
  cols.push({ key: 'Counted', w: W - 2 * M - used, right: false });
  const xOf = (i: number) => M + cols.slice(0, i).reduce((s, c) => s + c.w, 0);
  const put = (v: string | string[], i: number, y: number) => {
    const c = cols[i];
    doc.text(v, c.right ? xOf(i) + c.w - 1.5 : xOf(i) + 1.5, y, { align: c.right ? 'right' : 'left' });
  };

  let y = M;
  const header = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('Sold Parts - stock check', M, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Period: ${opts.period}${opts.filters ? `   |   ${opts.filters}` : ''}`, M, y + 11);
    doc.text(`Printed ${new Date().toLocaleString('en-GB')}`, W - M, y + 11, { align: 'right' });
    y += 16;
    doc.setFillColor(241, 245, 249);
    doc.rect(M, y, W - 2 * M, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    cols.forEach((c, i) => put(c.key, i, y + 4.8));
    y += 7;
    doc.setFont('helvetica', 'normal');
  };
  header();

  rows.forEach((r, n) => {
    const nameLines = doc.splitTextToSize(r.name, cols[1].w - 3) as string[];
    const rowH = Math.max(6.5, nameLines.length * 3.6 + 2.9);
    if (y + rowH > H - M - 12) {
      doc.addPage();
      y = M;
      header();
    }
    doc.setFontSize(8);
    put(String(n + 1), 0, y + 4.3);
    put(nameLines, 1, y + 4.3);
    put(r.sku || '-', 2, y + 4.3);
    put(String(r.bills), 3, y + 4.3);
    doc.setFont('helvetica', 'bold');
    put(String(r.qty), 4, y + 4.3);
    doc.setFont('helvetica', 'normal');
    put(formatLKR(r.value), 5, y + 4.3);
    put(r.stock == null ? '-' : String(r.stock), 6, y + 4.3);
    doc.setDrawColor(203, 213, 225);
    doc.rect(xOf(7) + 1.5, y + 1, cols[7].w - 3, rowH - 2); // box to write the shelf count in
    y += rowH;
    doc.line(M, y, W - M, y);
  });

  if (rows.length === 0) {
    doc.setFontSize(10);
    doc.text('No parts were sold for these filters.', M, y + 8);
  } else {
    if (y + 10 > H - M - 8) {
      doc.addPage();
      y = M;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(`Total: ${rows.length} parts`, M + 1.5, y + 5.5);
    put(String(rows.reduce((s, r) => s + r.qty, 0)), 4, y + 5.5);
    put(formatLKR(rows.reduce((s, r) => s + r.value, 0)), 5, y + 5.5);
    doc.setFont('helvetica', 'normal');
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 6, { align: 'right' });
    doc.text('Counted by: ____________________   Checked by: ____________________', M, H - 6);
    doc.setTextColor(0);
  }
  doc.save(`sold-parts_${opts.fileDate}.pdf`);
}
