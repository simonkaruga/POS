/**
 * Pochi la Biashara.
 *
 * Many small Kenyan businesses take M-Pesa on Pochi la Biashara: a business wallet on the owner's own phone number.
 * Safaricom's Daraja API covers Till and Paybill shortcodes only; money arriving in a Pochi wallet sends no callback to
 * anyone. The one reliable signal is the confirmation SMS M-PESA sends to the owner's phone.
 *
 * So Faida gives each business a private SMS inbox address. The Pochi phone forwards M-PESA's SMS to it (any SMS-forwarder
 * app can post to a web address), Faida reads the code, amount and payer, and the till matches the sale against what
 * has really arrived. Only messages whose sender is M-PESA count: anyone can text the phone a fake "Confirmed" message,
 * so a message from any other sender is kept as SUSPECT and never accepted as payment.
 */
import { BadRequestException, ConflictException } from '@nestjs/common';

export const POCHI_METHOD = 'MPESA_POCHI';
export const POCHI_TXN_TYPE = 'POCHI_SMS';

/** M-Pesa transaction codes: ten capital letters and digits, e.g. SKL3ABCD12. */
export const MPESA_CODE = /^[A-Z0-9]{10}$/;

export function normalizeMpesaCode(code: unknown): string {
  return String(code ?? '').replace(/\s+/g, '').toUpperCase();
}

export interface ParsedMpesaSms {
  code: string;
  amountCents: number;
  payerName: string;
  payerPhone: string;
  /** When M-PESA says the money arrived (Kenya time), or null if the message has no date. */
  receivedAt: Date | null;
}

/** Words that only appear in money going OUT of the wallet. */
const OUTGOING = /\b(sent to|paid to|withdraw|withdrawn|give ksh|you bought|transferred to|reversal|reversed)\b/i;

/**
 * Read an M-PESA "you have received" SMS. Returns null for anything that is not money coming in: balance checks,
 * money sent, airtime, promotions. Tolerant of the small wording differences between Send Money, Pochi la Biashara
 * and Till messages, because Safaricom has changed them over the years.
 */
export function parseMpesaReceivedSms(text: string): ParsedMpesaSms | null {
  const msg = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!msg) return null;
  const codeMatch = /\b([A-Z0-9]{10})\b\.?\s*Confirmed/i.exec(msg);
  if (!codeMatch || !/\breceived\b/i.test(msg) || OUTGOING.test(msg)) return null;
  const code = codeMatch[1].toUpperCase();
  if (!/[A-Z]/.test(code) || !/\d/.test(code)) return null;

  // The first amount is the payment; the balance comes later in the message.
  const amountMatch = /Ksh\.?\s?([\d,]+(?:\.\d{1,2})?)/i.exec(msg);
  if (!amountMatch) return null;
  const amountCents = Math.round(Number(amountMatch[1].replace(/,/g, '')) * 100);
  if (!Number.isFinite(amountCents) || amountCents <= 0) return null;

  // "from JOHN DOE 0712345678 on 20/11/26" (Send Money, Pochi) or "from 254712***678 JOHN DOE on ..." (Till).
  let payerName = '';
  let payerPhone = '';
  const fromMatch = /\bfrom\s+(.+?)\.?\s+on\s+\d{1,2}\/\d{1,2}\/\d{2,4}/i.exec(msg);
  if (fromMatch) {
    const who = fromMatch[1].trim();
    const phone = /(\+?254[\d*]{9}|0[17][\d*]{8})/.exec(who);
    payerPhone = phone ? phone[1] : '';
    payerName = (phone ? who.replace(phone[1], '') : who).replace(/\s{2,}/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '');
  }

  let receivedAt: Date | null = null;
  const when = /\bon\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+at\s+(\d{1,2}):(\d{2})\s*([AP]M)?/i.exec(msg);
  if (when) {
    const [, d, m, y, hh, mm, ap] = when;
    let hour = Number(hh) % 12;
    if (!ap) hour = Number(hh);
    else if (ap.toUpperCase() === 'PM') hour += 12;
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const iso = `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${String(hour).padStart(2, '0')}:${mm}:00+03:00`;
    const date = new Date(iso);
    receivedAt = Number.isNaN(date.getTime()) ? null : date;
  }

  return { code, amountCents, payerName: payerName.slice(0, 120), payerPhone, receivedAt };
}

/** Only M-PESA itself sends real confirmations. */
export function isMpesaSender(sender: unknown): boolean {
  return /^\s*m[-\s]?pesa\s*$/i.test(String(sender ?? ''));
}

/**
 * SMS-forwarder apps post in different shapes. Pull out the message text and the sender, whatever the field names.
 */
export function readForwardedSms(body: unknown): { text: string; sender: string | null } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const pickStr = (...keys: string[]) => {
    for (const k of keys) {
      const v = b[k] ?? b[k.toLowerCase()] ?? b[k.toUpperCase()];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  };
  const text = typeof body === 'string' ? body : pickStr('text', 'message', 'msg', 'body', 'content', 'sms', 'Body', 'key');
  const sender = typeof body === 'string' ? '' : pickStr('from', 'sender', 'address', 'phone', 'From', 'originatingAddress', 'number');
  return { text, sender: sender || null };
}

// ─── Checkout ──────────────────────────────────────────────────────────────────

export interface PochiPayment {
  code: string;
  amountCents: number;
  /** The arrived SMS payment this sale takes, when the business has an SMS inbox. */
  inboxId: string | null;
}

/** The two lookups checkPochiPayments makes (PrismaService, or a fake in tests). */
interface PochiDb {
  payment: { findFirst(args: any): PromiseLike<any> };
  mpesaC2BTransaction: { findFirst(args: any): PromiseLike<any> };
}

/**
 * Check every Pochi payment on a checkout before anything is written.
 *
 * Always: a real M-Pesa code, and one that has never paid for another sale (a code reused on a second receipt is the
 * commonest M-Pesa trick at a counter). With an SMS inbox set up, also: M-PESA's message for that code has arrived, it
 * has not been used, and it is for at least the amount being taken.
 */
export async function checkPochiPayments(
  db: PochiDb,
  businessId: string,
  inboxActive: boolean,
  payments: Array<{ method?: string; amountCents?: number; reference?: string }>,
): Promise<PochiPayment[]> {
  const out: PochiPayment[] = [];
  for (const p of payments ?? []) {
    if (String(p?.method ?? '').toUpperCase() !== POCHI_METHOD) continue;
    const code = normalizeMpesaCode(p.reference);
    if (!MPESA_CODE.test(code)) {
      throw new BadRequestException('Enter the M-Pesa code from the Pochi message: 10 letters and numbers, e.g. SKL3ABCD12.');
    }
    if (out.some((o) => o.code === code)) throw new BadRequestException(`M-Pesa code ${code} is entered twice.`);
    const used: { sale?: { receiptNumber: string } | null } | null = await db.payment.findFirst({
      where: { method: POCHI_METHOD, reference: code, sale: { businessId } },
      select: { sale: { select: { receiptNumber: true } } },
    });
    if (used) throw new ConflictException(`M-Pesa code ${code} has already paid for receipt ${used.sale?.receiptNumber ?? 'another sale'}.`);

    const amountCents = Number(p.amountCents ?? 0);
    let inboxId: string | null = null;
    if (inboxActive) {
      const arrived: { id: string; amountCents: number; status: string } | null = await db.mpesaC2BTransaction.findFirst({
        where: { businessId, transactionId: code, transactionType: POCHI_TXN_TYPE },
        select: { id: true, amountCents: true, status: true, customerName: true },
      });
      if (!arrived) throw new BadRequestException(`No M-PESA message for ${code} has reached Faida yet. Wait a moment for the SMS, then try again, or check the code.`);
      if (arrived.status === 'SUSPECT') throw new BadRequestException(`The message for ${code} did not come from M-PESA. Do not accept it as payment.`);
      if (arrived.status !== 'PENDING') throw new ConflictException(`M-Pesa code ${code} has already been used.`);
      if (arrived.amountCents < amountCents) {
        throw new BadRequestException(`M-PESA received KES ${(arrived.amountCents / 100).toLocaleString('en-KE')} for ${code}, less than the KES ${(amountCents / 100).toLocaleString('en-KE')} being taken.`);
      }
      inboxId = arrived.id;
    }
    out.push({ code, amountCents, inboxId });
  }
  return out;
}

/** Inside the sale's transaction: take the arrived payments, so two tills cannot both use one. */
export async function claimPochiPayments(
  tx: { mpesaC2BTransaction: { updateMany(args: any): Promise<{ count: number }> } },
  pochi: PochiPayment[],
  saleId: string,
  matchedBy: string,
): Promise<void> {
  for (const p of pochi) {
    if (!p.inboxId) continue;
    const claimed = await tx.mpesaC2BTransaction.updateMany({
      where: { id: p.inboxId, status: 'PENDING' },
      data: { status: 'MATCHED', saleId, matchedBy, matchedAt: new Date() },
    });
    if (claimed.count !== 1) throw new ConflictException(`M-Pesa code ${p.code} was just used on another till.`);
  }
}
