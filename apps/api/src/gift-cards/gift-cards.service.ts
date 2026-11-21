import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { intInRange, oneOf } from '../common/validate';
import { normalizeGiftCardCode } from './gift-card-tender';

/** How a gift card was paid for. Only CASH reaches the drawer count; the rest is recorded for the books. */
export const GIFT_CARD_PAYMENT_METHODS = ['CASH', 'MPESA', 'CARD', 'BANK'] as const;
type PaymentMethod = (typeof GIFT_CARD_PAYMENT_METHODS)[number];

/** KES 50 to KES 500,000 per card or top-up. */
const MIN_CENTS = 5_000;
const MAX_CENTS = 50_000_000;
/** No I, O, 0 or 1: a code read out over the counter cannot be misheard. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface MoneyIn {
  businessId: string;
  storeId: string;
  amountCents: number;
  payment: { method: string; reference?: string | null };
  actorId?: string | null;
}

/**
 * Gift cards. Selling or topping one up is money in, so it is recorded like any other: who took it, how, on which till.
 * Cards used to be created and topped up with no payment at all, so anyone allowed to make one could hand out spendable
 * value for nothing.
 */
@Injectable()
export class GiftCardsService {
  constructor(private prisma: PrismaService) {}

  private generateCode(): string {
    const bytes = randomBytes(12);
    let out = 'GC';
    for (let i = 0; i < 12; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return out;
  }

  private async moneyIn(m: MoneyIn): Promise<{ amountCents: number; method: PaymentMethod; reference: string | null }> {
    const amountCents = intInRange(m.amountCents, 'Amount (cents)', MIN_CENTS, MAX_CENTS);
    const method = oneOf(String(m.payment?.method ?? '').toUpperCase(), 'Payment method', GIFT_CARD_PAYMENT_METHODS);
    const reference = String(m.payment?.reference ?? '').trim() || null;
    if (method !== 'CASH' && !reference) throw new BadRequestException('Enter the M-Pesa code, card slip or bank reference for this payment.');
    if (!m.storeId) throw new BadRequestException('Choose the store taking the money.');
    const store = await this.prisma.store.findFirst({ where: { id: m.storeId, businessId: m.businessId }, select: { id: true } });
    if (!store) throw new BadRequestException('That store is not in this business.');
    return { amountCents, method, reference };
  }

  async createGiftCard(data: MoneyIn & { purchasedBy?: string }) {
    const money = await this.moneyIn(data);
    return this.prisma.$transaction(async (tx) => {
      const card = await tx.giftCard.create({
        data: {
          businessId: data.businessId,
          code: this.generateCode(),
          initialValueCents: money.amountCents,
          balanceCents: money.amountCents,
          purchasedBy: String(data.purchasedBy ?? '').trim().slice(0, 120) || null,
          status: 'ACTIVE',
        },
      });
      await tx.giftCardTransaction.create({ data: { giftCardId: card.id, type: 'ISSUE', amountCents: money.amountCents, balanceAfterCents: money.amountCents } });
      await tx.cashMovement.create({
        data: { businessId: data.businessId, storeId: data.storeId, cashierId: data.actorId ?? null, kind: 'PAY_IN', method: money.method, amountCents: money.amountCents, reason: 'GIFT_CARD_SALE', reference: money.reference ? `${card.code} ${money.reference}` : card.code },
      });
      return card;
    });
  }

  async getGiftCard(code: string) {
    const giftCard = await this.prisma.giftCard.findFirst({
      where: { code: normalizeGiftCardCode(code) },
      include: { transactions: { orderBy: { createdAt: 'desc' } } },
    });
    // An unknown code used to answer 200 with an empty body, which every client then
    // choked on while reading `.status` from it. A missing card is a 404.
    if (!giftCard) throw new NotFoundException('Gift card not found');
    return giftCard;
  }

  /**
   * Kept for tills on an older version, which call this after the sale. The sale now debits the card itself, so this
   * only answers with the balance; it never takes money off a second time.
   */
  async redeemGiftCard(code: string, _amountCents: number, saleId: string) {
    const card = await this.getGiftCard(code);
    const settled = saleId
      ? await this.prisma.giftCardTransaction.findFirst({ where: { giftCardId: card.id, saleId, type: 'REDEMPTION' }, select: { id: true } })
      : null;
    if (!settled) throw new BadRequestException('Gift cards are taken as payment at checkout. Ring the sale up with the card as the payment.');
    return { balanceCents: card.balanceCents };
  }

  async topUpGiftCard(code: string, data: MoneyIn) {
    const card = await this.getGiftCard(code);
    if (card.businessId !== data.businessId) throw new NotFoundException('Gift card not found');
    const money = await this.moneyIn(data);
    return this.prisma.$transaction(async (tx) => {
      await tx.giftCard.updateMany({ where: { id: card.id }, data: { balanceCents: { increment: money.amountCents }, status: 'ACTIVE' } });
      const after = await tx.giftCard.findFirst({ where: { id: card.id }, select: { balanceCents: true } });
      const balanceCents = after?.balanceCents ?? card.balanceCents + money.amountCents;
      await tx.giftCardTransaction.create({ data: { giftCardId: card.id, type: 'TOP_UP', amountCents: money.amountCents, balanceAfterCents: balanceCents } });
      await tx.cashMovement.create({
        data: { businessId: data.businessId, storeId: data.storeId, cashierId: data.actorId ?? null, kind: 'PAY_IN', method: money.method, amountCents: money.amountCents, reason: 'GIFT_CARD_TOP_UP', reference: money.reference ? `${card.code} ${money.reference}` : card.code },
      });
      return { balanceCents };
    });
  }

  async getGiftCards(businessId: string, status?: string) {
    return this.prisma.giftCard.findMany({
      where: {
        businessId,
        ...(status && { status }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
