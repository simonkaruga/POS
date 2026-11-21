/**
 * Gift cards as a way to pay, settled by the server inside the sale.
 *
 * The till used to save the sale first and then ask, separately and without waiting, for the card to be debited. Any
 * failure was ignored, so a sale "paid" with an empty, unknown or already-spent card went through and the goods left
 * for nothing; one card could pay several sales at once; an offline sale never touched the card; the restaurant
 * checkout never debited cards at all. Now the card is checked before anything is written and debited in the sale's own
 * transaction, conditionally, so two tills cannot spend the same balance.
 */
import { BadRequestException, ConflictException } from '@nestjs/common';

export const GIFT_CARD_METHOD = 'GIFT_CARD';

export const normalizeGiftCardCode = (code: unknown): string => String(code ?? '').replace(/\s+/g, '').toUpperCase();

export interface GiftCardTender {
  code: string;
  cardId: string;
  amountCents: number;
}

interface GiftCardDb {
  giftCard: { findFirst(args: any): PromiseLike<any> };
}

const kes = (cents: number) => `KES ${(cents / 100).toLocaleString('en-KE')}`;

/** Before the sale: every gift-card payment names a live card of this business with enough on it. */
export async function checkGiftCardPayments(
  db: GiftCardDb,
  businessId: string,
  payments: Array<{ method?: string; amountCents?: number; reference?: string }>,
): Promise<GiftCardTender[]> {
  const byCode = new Map<string, number>();
  for (const p of payments ?? []) {
    if (String(p?.method ?? '').toUpperCase() !== GIFT_CARD_METHOD) continue;
    const code = normalizeGiftCardCode(p.reference);
    if (!code) throw new BadRequestException('A gift card payment needs the card code.');
    const amount = Number(p.amountCents ?? 0);
    if (!Number.isInteger(amount) || amount <= 0) throw new BadRequestException('A gift card payment must be a whole amount above zero.');
    byCode.set(code, (byCode.get(code) ?? 0) + amount);
  }
  const out: GiftCardTender[] = [];
  for (const [code, amountCents] of byCode) {
    const card: { id: string; status: string; balanceCents: number } | null = await db.giftCard.findFirst({
      where: { code, businessId },
      select: { id: true, status: true, balanceCents: true },
    });
    if (!card) throw new BadRequestException(`Gift card ${code} was not found.`);
    if (card.status !== 'ACTIVE') throw new BadRequestException(`Gift card ${code} is ${card.status === 'REDEEMED' ? 'used up' : 'not active'}.`);
    if (card.balanceCents < amountCents) throw new BadRequestException(`Gift card ${code} has ${kes(card.balanceCents)}, less than the ${kes(amountCents)} being taken.`);
    out.push({ code, cardId: card.id, amountCents });
  }
  return out;
}

/** Inside the sale's transaction: debit each card only if it still holds enough. */
export async function claimGiftCards(tx: any, tenders: GiftCardTender[], saleId: string): Promise<void> {
  for (const t of tenders) {
    const debited = await tx.giftCard.updateMany({
      where: { id: t.cardId, status: 'ACTIVE', balanceCents: { gte: t.amountCents } },
      data: { balanceCents: { decrement: t.amountCents } },
    });
    if (debited.count !== 1) throw new ConflictException(`Gift card ${t.code} was just used on another till. Check its balance and try again.`);
    const card = await tx.giftCard.findFirst({ where: { id: t.cardId }, select: { balanceCents: true } });
    const balance = card?.balanceCents ?? 0;
    if (balance === 0) await tx.giftCard.updateMany({ where: { id: t.cardId }, data: { status: 'REDEEMED' } });
    await tx.giftCardTransaction.create({
      data: { giftCardId: t.cardId, saleId, type: 'REDEMPTION', amountCents: -t.amountCents, balanceAfterCents: balance },
    });
  }
}

/**
 * A void gives back to the cards first what the cards paid, up to what is being refunded. The rest of a refund goes back
 * the way the other money came in, as before.
 */
export async function refundGiftCards(
  tx: any,
  businessId: string,
  sale: { id: string; payments: Array<{ method: string; amountCents: number; reference?: string | null }> },
  refundCents: number,
): Promise<number> {
  let left = Math.max(0, refundCents);
  let refunded = 0;
  for (const p of sale.payments) {
    if (left <= 0) break;
    if (String(p.method).toUpperCase() !== GIFT_CARD_METHOD || !p.reference) continue;
    const back = Math.min(left, p.amountCents);
    const card = await tx.giftCard.findFirst({ where: { code: normalizeGiftCardCode(p.reference), businessId }, select: { id: true, balanceCents: true } });
    if (!card) continue;
    const balance = card.balanceCents + back;
    await tx.giftCard.updateMany({ where: { id: card.id }, data: { balanceCents: { increment: back }, status: 'ACTIVE' } });
    await tx.giftCardTransaction.create({ data: { giftCardId: card.id, saleId: sale.id, type: 'REFUND', amountCents: back, balanceAfterCents: balance } });
    left -= back;
    refunded += back;
  }
  return refunded;
}
