import type { DrawerSummary } from './cash-drawer.service';

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
export const MAX_SHIFT_REPORT_EMAILS = 5;

/**
 * The shift report recipients as typed in Settings ("me@x.com, accountant@y.co.ke"), cleaned: split on commas,
 * semicolons or spaces, lower-cased, de-duplicated. Throws a readable message for anything that is not an address.
 * Empty input is null, meaning no email.
 */
export function parseShiftReportEmails(input: unknown): string | null {
  if (input == null) return null;
  const parts = String(input).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (parts.length === 0) return null;
  const bad = parts.find((p) => !EMAIL_RE.test(p));
  if (bad) throw new Error(`"${bad}" is not an email address.`);
  const unique = [...new Set(parts)];
  if (unique.length > MAX_SHIFT_REPORT_EMAILS) throw new Error(`Up to ${MAX_SHIFT_REPORT_EMAILS} addresses can get the shift report.`);
  return unique.join(', ');
}

export function shiftReportRecipients(stored: string | null | undefined): string[] {
  if (!stored) return [];
  return stored.split(/[\s,;]+/).map((s) => s.trim()).filter((s) => EMAIL_RE.test(s));
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const kes = (cents: number) =>
  `KES ${(cents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash', MPESA: 'M-Pesa', MPESA_TILL: 'M-Pesa Till', MPESA_PAYBILL: 'M-Pesa Paybill', MPESA_POCHI: 'Pochi la Biashara',
  CARD: 'Card', CREDIT: 'On credit', BANK_TRANSFER: 'Bank transfer', GIFT_CARD: 'Gift card', DEPOSIT: 'Deposit', CHEQUE: 'Cheque',
};

const when = (d: Date) =>
  d.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export interface ShiftReportInput {
  businessName: string;
  storeName: string;
  cashierName: string;
  tillNumber?: number | null;
  openedAt: Date;
  closedAt: Date;
  openingBalanceCents: number;
  closingBalanceCents: number;
  varianceCents: number;
  notes?: string | null;
  summary: DrawerSummary;
}

/** The end-of-shift email: what was sold, how it was paid, and whether the cash counted matches. */
export function buildShiftReportEmail(r: ShiftReportInput): { subject: string; html: string; text: string } {
  const s = r.summary;
  const till = r.tillNumber ? ` · Till ${r.tillNumber}` : '';
  const short = r.varianceCents < 0;
  const varianceLabel = r.varianceCents === 0 ? 'Cash matches' : short ? 'Cash short' : 'Cash over';
  const varianceColour = r.varianceCents === 0 ? '#15803d' : Math.abs(r.varianceCents) > 500 ? '#b91c1c' : '#b45309';
  const subject = `${r.businessName}: shift closed by ${r.cashierName}, ${kes(s.totalSalesCents)} sold${r.varianceCents === 0 ? '' : `, ${varianceLabel.toLowerCase()} ${kes(Math.abs(r.varianceCents))}`}`;

  const row = (label: string, value: string, strong = false) =>
    `<tr><td style="padding:6px 0;color:#4b5563">${esc(label)}</td><td style="padding:6px 0;text-align:right;${strong ? 'font-weight:700;color:#111827' : 'color:#111827'}">${esc(value)}</td></tr>`;

  const methods = s.paymentBreakdown
    .filter((p) => p.amountCents !== 0)
    .map((p) => row(`${METHOD_LABELS[p.method] ?? p.method} (${p.count})`, kes(p.amountCents)))
    .join('');

  const html = `
  <div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:560px;margin:0 auto;color:#111827">
    <p style="margin:0 0 4px;color:#6b7280;font-size:13px">${esc(r.storeName)}${esc(till)}</p>
    <h2 style="margin:0 0 4px;font-size:20px">Shift closed by ${esc(r.cashierName)}</h2>
    <p style="margin:0 0 20px;color:#6b7280;font-size:13px">${esc(when(r.openedAt))} to ${esc(when(r.closedAt))}</p>
    <div style="border-radius:12px;padding:16px;background:${varianceColour}14;border:1px solid ${varianceColour}55;margin-bottom:20px">
      <div style="font-size:13px;color:${varianceColour};font-weight:700">${esc(varianceLabel)}</div>
      <div style="font-size:24px;font-weight:800;color:${varianceColour}">${r.varianceCents === 0 ? kes(0) : `${short ? '−' : '+'}${kes(Math.abs(r.varianceCents))}`}</div>
      <div style="font-size:13px;color:#4b5563">Counted ${esc(kes(r.closingBalanceCents))}, expected ${esc(kes(s.expectedClosingCents))}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      ${row('Sales', `${s.salesCount}`)}
      ${row('Total sold', kes(s.totalSalesCents), true)}
      ${row('VAT in that', kes(s.totalVatCents))}
      ${s.refundsCents ? row('Refunds', kes(s.refundsCents)) : ''}
      ${s.expensesCents ? row('Paid out as expenses', kes(s.expensesCents)) : ''}
    </table>
    ${methods ? `<h3 style="font-size:14px;margin:20px 0 4px">How customers paid</h3><table style="width:100%;border-collapse:collapse;font-size:14px">${methods}</table>` : ''}
    <h3 style="font-size:14px;margin:20px 0 4px">Cash drawer</h3>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      ${row('Opening float', kes(r.openingBalanceCents))}
      ${row('Cash sales', kes(s.cashSalesCents))}
      ${s.cashPayInsCents ? row('Cash taken in (deposits)', kes(s.cashPayInsCents)) : ''}
      ${s.cashRefundsCents ? row('Cash refunds', `−${kes(s.cashRefundsCents)}`) : ''}
      ${s.cashPayOutsCents ? row('Cash paid back out', `−${kes(s.cashPayOutsCents)}`) : ''}
      ${row('Expected in drawer', kes(s.expectedClosingCents), true)}
      ${row('Counted', kes(r.closingBalanceCents), true)}
    </table>
    ${r.notes ? `<p style="margin:16px 0 0;font-size:13px;color:#4b5563"><b>Cashier's note:</b> ${esc(r.notes)}</p>` : ''}
    <p style="color:#9ca3af;font-size:12px;margin-top:28px">Sent by Faida POS when the till was closed. Change who gets this in Settings.</p>
  </div>`;

  const text = [
    `Shift closed by ${r.cashierName} at ${r.storeName}${till}`,
    `${when(r.openedAt)} to ${when(r.closedAt)}`,
    `${varianceLabel}: ${kes(Math.abs(r.varianceCents))} (counted ${kes(r.closingBalanceCents)}, expected ${kes(s.expectedClosingCents)})`,
    `Sales: ${s.salesCount}, total ${kes(s.totalSalesCents)}`,
    ...s.paymentBreakdown.filter((p) => p.amountCents !== 0).map((p) => `${METHOD_LABELS[p.method] ?? p.method}: ${kes(p.amountCents)}`),
  ].join('\n');

  return { subject, html, text };
}
