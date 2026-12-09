/** A column of a simple PDF table. `w` is a share of the page width (the widths are scaled to fit). */
export interface PdfColumn {
  label: string;
  w: number;
  right?: boolean;
}

/**
 * Download a plain A4 table as PDF: title, sub-title line, header row repeated on each page,
 * optional summary lines (label → value) after the table, and page numbers.
 */
export async function downloadTablePdf(opts: {
  title: string;
  subtitle?: string;
  columns: PdfColumn[];
  rows: string[][];
  summary?: [string, string][];
  filename: string;
  landscape?: boolean;
  /** Open the print dialog instead of downloading. */
  print?: boolean;
}) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: opts.landscape ? 'landscape' : 'portrait' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 12;
  const totalW = opts.columns.reduce((s, c) => s + c.w, 0);
  const cols = opts.columns.map((c) => ({ ...c, w: (c.w / totalW) * (W - 2 * M) }));
  const xOf = (i: number) => M + cols.slice(0, i).reduce((s, c) => s + c.w, 0);
  const put = (v: string | string[], i: number, y: number) => {
    const c = cols[i];
    doc.text(v, c.right ? xOf(i) + c.w - 1.5 : xOf(i) + 1.5, y, { align: c.right ? 'right' : 'left' });
  };

  let y = M;
  const header = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(opts.title, M, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    if (opts.subtitle) doc.text(opts.subtitle, M, y + 11);
    doc.text(`Printed ${new Date().toLocaleString('en-GB')}`, W - M, y + 11, { align: 'right' });
    y += 16;
    doc.setFillColor(241, 245, 249);
    doc.rect(M, y, W - 2 * M, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    cols.forEach((c, i) => put(c.label, i, y + 4.8));
    y += 7;
    doc.setFont('helvetica', 'normal');
  };
  header();

  doc.setFontSize(8);
  if (opts.rows.length === 0) {
    doc.setTextColor(148, 163, 184);
    doc.text('No entries.', M + 1.5, y + 5);
    doc.setTextColor(0, 0, 0);
    y += 8;
  }
  for (const r of opts.rows) {
    const cells = r.map((v, i) => (cols[i].right ? [v] : (doc.splitTextToSize(v || '-', cols[i].w - 3) as string[])));
    const rowH = Math.max(6.5, Math.max(...cells.map((c) => c.length)) * 3.6 + 2.9);
    if (y + rowH > H - M - 8) {
      doc.addPage();
      y = M;
      header();
      doc.setFontSize(8);
    }
    cells.forEach((c, i) => put(c, i, y + 4.3));
    y += rowH;
    doc.setDrawColor(226, 232, 240);
    doc.line(M, y, W - M, y);
  }

  if (opts.summary?.length) {
    y += 3;
    if (y + opts.summary.length * 5.5 > H - M - 8) {
      doc.addPage();
      y = M;
    }
    doc.setFontSize(9);
    for (const [label, value] of opts.summary) {
      doc.setFont('helvetica', 'normal');
      doc.text(label, W - M - 45, y + 4, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(value, W - M - 1.5, y + 4, { align: 'right' });
      y += 5.5;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${p} of ${pages}`, W / 2, H - 6, { align: 'center' });
    doc.setTextColor(0, 0, 0);
  }
  if (opts.print) {
    // Print from a hidden frame (a new window opened after the PDF is built would be blocked as a pop-up).
    const url = URL.createObjectURL(doc.output('blob'));
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.src = url;
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
    };
    document.body.appendChild(frame);
  } else doc.save(opts.filename);
}
