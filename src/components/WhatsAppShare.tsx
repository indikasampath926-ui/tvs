'use client';

import { useState } from 'react';
import { useBusiness } from '@/components/BusinessProfile';
import { businessContactLine, type BusinessProfile } from '@/lib/business';
import { formatLKR, lineTotal } from '@/lib/format';
import type { Invoice } from '@/lib/types';
import { forCustomer } from './DocItemsTable';

/** Sri Lankan mobile → WhatsApp number: "077 123 4567" → "94771234567". Empty if it doesn't look like a phone. */
export function waNumber(phone: string | null | undefined): string {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = `94${d.slice(1)}`;
  else if (d.length === 9) d = `94${d}`;
  return d.length >= 11 ? d : '';
}

/** Amount paid per method, in the order first used: [["Cash", 3000], ["Card", 1500]]. */
export function paidByMethod(i: Invoice): [string, number][] {
  const m = new Map<string, number>();
  for (const p of i.payments) m.set(p.method, (m.get(p.method) ?? 0) + Number(p.amount));
  return [...m];
}

/** The invoice as a WhatsApp message (same lines as the printed bill: parts, then one "Labour Charges" line). */
export function invoiceMessage(inv: Invoice, biz: BusinessProfile): string {
  const lines = forCustomer(inv.items).map((i) => `• ${i.name}${i.qty > 1 ? ` × ${i.qty}` : ''} — ${formatLKR(lineTotal(i))}`);
  return [
    `*${biz.name}*`,
    `Invoice *${inv.invoiceNumber}* — ${inv.date}`,
    inv.plateNumber ? `Vehicle: ${inv.plateNumber}${inv.makeModel ? ` (${inv.makeModel})` : ''}` : 'Spare parts sale',
    '',
    ...lines,
    ...(inv.warrantyParts ?? []).map((p) => `• ${p.partName}${p.qty > 1 ? ` × ${p.qty}` : ''} — 🛡 Warranty Replacement ${formatLKR(0)}`),
    '',
    `Subtotal: ${formatLKR(inv.subtotal)}`,
    ...(inv.discount ? [`Discount: - ${formatLKR(inv.discount)}`] : []),
    `*Net Total: ${formatLKR(inv.totalAmount)}*`,
    ...paidByMethod(inv).map(([m, amt]) => `Paid by ${m}: ${formatLKR(amt)}`),
    ...(inv.totalAmount - inv.paidAmount > 0.005 ? [`Balance (Credit): ${formatLKR(inv.totalAmount - inv.paidAmount)}`] : []),
    ...(inv.nextServiceKm ? ['', `🔧 Next service at *${inv.nextServiceKm.toLocaleString()} km*`] : []),
    '',
    `Thank you for servicing with ${biz.name}! 🙏`,
    businessContactLine(biz),
  ].join('\n');
}

/** WhatsApp logo (brand glyph), sized like the lucide icons. */
export function WhatsAppIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.04 21.8h-.01a9.8 9.8 0 0 1-5-1.37l-.36-.21-3.72.98 1-3.63-.24-.37a9.77 9.77 0 0 1-1.5-5.2c0-5.4 4.4-9.8 9.82-9.8 2.62 0 5.08 1.02 6.93 2.88a9.74 9.74 0 0 1 2.87 6.94c0 5.4-4.4 9.8-9.8 9.8m8.36-18.16A11.73 11.73 0 0 0 12.04.17C5.5.17.18 5.5.18 12.03c0 2.09.55 4.13 1.59 5.93L.08 24l6.2-1.63a11.82 11.82 0 0 0 5.75 1.47h.01c6.54 0 11.86-5.33 11.86-11.87 0-3.17-1.23-6.15-3.48-8.39" />
    </svg>
  );
}

/** Turn the invoice shown in the window (#printable-area) into an A5 PDF, exactly as it looks. */
async function invoicePdf(inv: Invoice): Promise<File> {
  const el = document.getElementById('printable-area');
  if (!el) throw new Error('Invoice is not open on screen.');
  const [{ toPng }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
  const png = await toPng(el, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true });
  const img = new Image();
  img.src = png;
  await img.decode();

  // A5 portrait (148 × 210 mm), 6 mm margins; shrink to fit one page if the bill is long.
  const pdf = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait' });
  const margin = 6;
  const maxW = 148 - margin * 2;
  const maxH = 210 - margin * 2;
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  pdf.addImage(png, 'PNG', (148 - w) / 2, margin, w, h);
  return new File([pdf.output('blob')], `${inv.invoiceNumber}.pdf`, { type: 'application/pdf' });
}

/**
 * Sends the invoice as a PDF:
 *  - phones / Windows Chrome & Edge: opens the Share menu with the PDF attached → pick WhatsApp;
 *  - otherwise: downloads the PDF and opens the customer's WhatsApp chat to attach it.
 */
export function WhatsAppShareButton({ invoice }: { invoice: Invoice }) {
  const [busy, setBusy] = useState(false);
  const biz = useBusiness();
  const number = waNumber(invoice.customerPhone);
  const shortText = `${biz.name} — Invoice ${invoice.invoiceNumber} (${formatLKR(invoice.totalAmount)}). Thank you!`;

  const send = async () => {
    setBusy(true);
    try {
      const file = await invoicePdf(invoice);
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `Invoice ${invoice.invoiceNumber}`, text: shortText });
        return;
      }
      // No file sharing here: save the PDF, then open the chat so it can be attached.
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const text = `${invoiceMessage(invoice, biz)}\n\n📎 Invoice PDF attached: ${file.name}`;
      window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      alert(`${file.name} was downloaded.\n\nWhatsApp is opening — attach the PDF (📎 → Document) and send.`);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') alert(`Could not create the PDF: ${(e as Error)?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={send}
      disabled={busy}
      title={number ? `Send the invoice PDF to ${invoice.customerPhone} on WhatsApp` : 'Send the invoice PDF on WhatsApp'}
      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#25D366] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1ebe5b] disabled:opacity-60"
    >
      <WhatsAppIcon /> {busy ? 'Preparing PDF…' : 'WhatsApp PDF'}
    </button>
  );
}
