import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { isMpesaSender, parseMpesaReceivedSms, POCHI_TXN_TYPE, readForwardedSms } from './pochi';

export type SmsInboxOutcome =
  | { ok: true; result: 'RECORDED'; code: string; verified: boolean }
  | { ok: true; result: 'DUPLICATE'; code: string }
  | { ok: true; result: 'IGNORED'; reason: string };

/**
 * The private SMS inbox a business's Pochi la Biashara phone forwards M-PESA messages to. See ./pochi.ts for why.
 * The address carries a long random secret; anyone holding it can post messages, so the owner can change it at any
 * time, and only messages from the sender "MPESA" are ever accepted as payment.
 */
@Injectable()
export class SmsInboxService {
  private readonly logger = new Logger(SmsInboxService.name);

  constructor(private prisma: PrismaService) {}

  async settings(businessId: string) {
    const b = await this.prisma.business.findUnique({ where: { id: businessId }, select: { smsInboxToken: true, smsInboxLastAt: true } });
    if (!b) throw new NotFoundException('Business not found');
    const [received, suspect] = await Promise.all([
      this.prisma.mpesaC2BTransaction.count({ where: { businessId, transactionType: POCHI_TXN_TYPE } }),
      this.prisma.mpesaC2BTransaction.count({ where: { businessId, transactionType: POCHI_TXN_TYPE, status: 'SUSPECT' } }),
    ]);
    return {
      active: !!b.smsInboxToken,
      /** Relative to the API's /api/v1; the web app adds its own origin. */
      path: b.smsInboxToken ? `/payments/sms/${b.smsInboxToken}` : null,
      lastReceivedAt: b.smsInboxLastAt,
      received,
      suspect,
    };
  }

  /** Turn the inbox on, or give it a new secret address (the old one stops working at once). */
  async rotate(businessId: string) {
    await this.prisma.business.update({ where: { id: businessId }, data: { smsInboxToken: randomBytes(24).toString('base64url') } });
    return this.settings(businessId);
  }

  /** Turn it off. The till then accepts Pochi codes on their format and uniqueness alone. */
  async disable(businessId: string) {
    await this.prisma.business.update({ where: { id: businessId }, data: { smsInboxToken: null } });
    return this.settings(businessId);
  }

  /** A forwarded SMS. Always answers 200 (a forwarder app retries anything else forever), saying what happened. */
  async receive(token: string, body: unknown, senderHint?: string | null): Promise<SmsInboxOutcome | null> {
    const t = String(token ?? '').trim();
    if (t.length < 20) return null;
    const business = await this.prisma.business.findUnique({ where: { smsInboxToken: t }, select: { id: true } });
    if (!business) return null;

    const { text, sender: bodySender } = readForwardedSms(body);
    const sender = bodySender ?? senderHint ?? null;
    await this.prisma.business.update({ where: { id: business.id }, data: { smsInboxLastAt: new Date() } });

    const parsed = parseMpesaReceivedSms(text);
    if (!parsed) return { ok: true, result: 'IGNORED', reason: 'Not an M-PESA payment received message' };

    // A message that does not come from M-PESA is kept, flagged, and never accepted as payment.
    const verified = isMpesaSender(sender);
    const exists = await this.prisma.mpesaC2BTransaction.findUnique({ where: { transactionId: parsed.code }, select: { id: true } });
    if (exists) return { ok: true, result: 'DUPLICATE', code: parsed.code };
    try {
      await this.prisma.mpesaC2BTransaction.create({
        data: {
          businessId: business.id,
          transactionId: parsed.code,
          transactionType: POCHI_TXN_TYPE,
          phoneNumber: parsed.payerPhone,
          customerName: parsed.payerName || 'M-Pesa customer',
          amountCents: parsed.amountCents,
          shortCode: 'POCHI',
          status: verified ? 'PENDING' : 'SUSPECT',
          rawPayload: { text: text.slice(0, 1000), sender, receivedAt: parsed.receivedAt?.toISOString() ?? null },
          ...(parsed.receivedAt ? { createdAt: parsed.receivedAt } : {}),
        },
      });
    } catch (e: any) {
      // Two forwards of the same SMS racing each other.
      if (e?.code === 'P2002') return { ok: true, result: 'DUPLICATE', code: parsed.code };
      throw e;
    }
    if (!verified) this.logger.warn(`SMS inbox for ${business.id}: ${parsed.code} came from "${sender ?? 'unknown'}", not M-PESA; kept as SUSPECT`);
    return { ok: true, result: 'RECORDED', code: parsed.code, verified };
  }

  /** What has arrived lately, for the till to pick from. Newest first. */
  async recent(businessId: string, hours = 12) {
    const since = new Date(Date.now() - hours * 3600_000);
    const rows = await this.prisma.mpesaC2BTransaction.findMany({
      where: { businessId, transactionType: POCHI_TXN_TYPE, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, transactionId: true, amountCents: true, customerName: true, phoneNumber: true, status: true, createdAt: true, saleId: true },
    });
    return rows.map((r) => ({ ...r, code: r.transactionId, phone: maskPhone(r.phoneNumber) }));
  }
}

/** Show enough of the payer's number to recognise it, not the whole thing. */
function maskPhone(p: string): string {
  const d = String(p ?? '');
  if (d.includes('*') || d.length < 7) return d;
  return `${d.slice(0, 4)}***${d.slice(-3)}`;
}
