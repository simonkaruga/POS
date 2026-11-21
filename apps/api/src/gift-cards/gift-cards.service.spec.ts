import { GiftCardsService } from './gift-cards.service';
import { checkGiftCardPayments, claimGiftCards, refundGiftCards } from './gift-card-tender';

/** An in-memory database with just what gift cards touch. */
function db() {
  const cards: any[] = [];
  const txns: any[] = [];
  const moves: any[] = [];
  const match = (row: any, where: any) => Object.entries(where ?? {}).every(([k, v]: [string, any]) => {
    if (v && typeof v === 'object' && 'gte' in v) return row[k] >= v.gte;
    return row[k] === v;
  });
  const apply = (row: any, data: any) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && 'increment' in (v as any)) row[k] += (v as any).increment;
      else if (v && typeof v === 'object' && 'decrement' in (v as any)) row[k] -= (v as any).decrement;
      else row[k] = v;
    }
  };
  const prisma: any = {
    store: { findFirst: async ({ where }: any) => (where.id === 'store1' && where.businessId === 'b1' ? { id: 'store1' } : null) },
    giftCard: {
      create: async ({ data }: any) => { const c = { id: `card${cards.length + 1}`, ...data }; cards.push(c); return c; },
      findFirst: async ({ where, include }: any) => {
        const c = cards.find((x) => match(x, where));
        return c ? { ...c, ...(include ? { transactions: txns.filter((t) => t.giftCardId === c.id) } : {}) } : null;
      },
      findMany: async ({ where }: any) => cards.filter((c) => c.businessId === where.businessId),
      updateMany: async ({ where, data }: any) => {
        const hit = cards.filter((c) => match(c, where));
        hit.forEach((c) => apply(c, data));
        return { count: hit.length };
      },
    },
    giftCardTransaction: {
      create: async ({ data }: any) => { txns.push(data); return data; },
      findFirst: async ({ where }: any) => txns.find((t) => match(t, where)) ?? null,
    },
    cashMovement: { create: async ({ data }: any) => { moves.push(data); return data; } },
  };
  prisma.$transaction = async (fn: any) => fn(prisma);
  return { prisma, cards, txns, moves, svc: new GiftCardsService(prisma) };
}

const sell = { businessId: 'b1', storeId: 'store1', amountCents: 500_000, payment: { method: 'CASH' }, actorId: 'u1' };

describe('selling and topping up gift cards', () => {
  it('records the money taken on the till, with an unguessable code', async () => {
    const w = db();
    const card = await w.svc.createGiftCard(sell);
    expect(card.code).toMatch(/^GC[A-HJ-NP-Z2-9]{12}$/);
    expect(card.balanceCents).toBe(500_000);
    expect(w.moves).toEqual([expect.objectContaining({ kind: 'PAY_IN', method: 'CASH', amountCents: 500_000, reason: 'GIFT_CARD_SALE', cashierId: 'u1', storeId: 'store1' })]);
    expect(w.txns[0]).toMatchObject({ type: 'ISSUE', amountCents: 500_000 });
  });

  it('refuses a card with no payment, a silly amount, or a store from elsewhere', async () => {
    const w = db();
    await expect(w.svc.createGiftCard({ ...sell, payment: undefined as any })).rejects.toThrow('Payment method');
    await expect(w.svc.createGiftCard({ ...sell, amountCents: -100 })).rejects.toThrow();
    await expect(w.svc.createGiftCard({ ...sell, amountCents: 100 })).rejects.toThrow();
    await expect(w.svc.createGiftCard({ ...sell, storeId: 'other' })).rejects.toThrow('not in this business');
    await expect(w.svc.createGiftCard({ ...sell, payment: { method: 'MPESA' } })).rejects.toThrow('M-Pesa code');
    expect(w.cards).toHaveLength(0);
  });

  it('tops up only with a payment, and never with a negative amount', async () => {
    const w = db();
    const card = await w.svc.createGiftCard(sell);
    await expect(w.svc.topUpGiftCard(card.code, { ...sell, amountCents: -500_000 })).rejects.toThrow();
    const r = await w.svc.topUpGiftCard(card.code, { ...sell, amountCents: 200_000, payment: { method: 'MPESA', reference: 'TKA4B2C3D4' } });
    expect(r.balanceCents).toBe(700_000);
    expect(w.moves[1]).toMatchObject({ reason: 'GIFT_CARD_TOP_UP', method: 'MPESA', amountCents: 200_000 });
  });

  it('the old after-the-sale redeem call never takes money a second time', async () => {
    const w = db();
    const card = await w.svc.createGiftCard(sell);
    await expect(w.svc.redeemGiftCard(card.code, 100_000, 'sale-x')).rejects.toThrow('taken as payment at checkout');
    const tenders = await checkGiftCardPayments(w.prisma, 'b1', [{ method: 'GIFT_CARD', amountCents: 100_000, reference: card.code }]);
    await claimGiftCards(w.prisma, tenders, 'sale-1');
    expect(await w.svc.redeemGiftCard(card.code, 100_000, 'sale-1')).toEqual({ balanceCents: 400_000 });
    expect(w.cards[0].balanceCents).toBe(400_000);
  });
});

describe('gift cards at checkout', () => {
  it('refuses an unknown, empty or short card before the sale is written', async () => {
    const w = db();
    const card = await w.svc.createGiftCard(sell);
    await expect(checkGiftCardPayments(w.prisma, 'b1', [{ method: 'GIFT_CARD', amountCents: 100, reference: 'GCNOPE' }])).rejects.toThrow('not found');
    await expect(checkGiftCardPayments(w.prisma, 'b1', [{ method: 'GIFT_CARD', amountCents: 600_000, reference: card.code }])).rejects.toThrow('less than');
    await expect(checkGiftCardPayments(w.prisma, 'b2', [{ method: 'GIFT_CARD', amountCents: 100, reference: card.code }])).rejects.toThrow('not found');
  });

  it('debits once, so two tills cannot spend the same balance', async () => {
    const w = db();
    const card = await w.svc.createGiftCard(sell);
    const pay = [{ method: 'GIFT_CARD', amountCents: 400_000, reference: card.code.toLowerCase() }];
    const a = await checkGiftCardPayments(w.prisma, 'b1', pay);
    const b = await checkGiftCardPayments(w.prisma, 'b1', pay); // both tills checked before either wrote
    await claimGiftCards(w.prisma, a, 'sale-a');
    await expect(claimGiftCards(w.prisma, b, 'sale-b')).rejects.toThrow('just used on another till');
    expect(w.cards[0].balanceCents).toBe(100_000);
  });

  it('marks a card used up at zero, and a void puts the money back', async () => {
    const w = db();
    const card = await w.svc.createGiftCard(sell);
    const t = await checkGiftCardPayments(w.prisma, 'b1', [{ method: 'GIFT_CARD', amountCents: 500_000, reference: card.code }]);
    await claimGiftCards(w.prisma, t, 'sale-1');
    expect(w.cards[0]).toMatchObject({ balanceCents: 0, status: 'REDEEMED' });
    const refunded = await refundGiftCards(w.prisma, 'b1', { id: 'sale-1', payments: [{ method: 'GIFT_CARD', amountCents: 500_000, reference: card.code }] }, 500_000);
    expect(refunded).toBe(500_000);
    expect(w.cards[0]).toMatchObject({ balanceCents: 500_000, status: 'ACTIVE' });
  });

  it('a partial void refunds the card only what is being refunded', async () => {
    const w = db();
    const card = await w.svc.createGiftCard(sell);
    const t = await checkGiftCardPayments(w.prisma, 'b1', [{ method: 'GIFT_CARD', amountCents: 300_000, reference: card.code }]);
    await claimGiftCards(w.prisma, t, 'sale-1');
    await refundGiftCards(w.prisma, 'b1', { id: 'sale-1', payments: [{ method: 'CASH', amountCents: 100_000 }, { method: 'GIFT_CARD', amountCents: 300_000, reference: card.code }] }, 50_000);
    expect(w.cards[0].balanceCents).toBe(250_000);
  });
});
