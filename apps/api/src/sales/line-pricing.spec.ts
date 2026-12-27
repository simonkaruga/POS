import { approvalNeeded, priceLine, promotionDiscount } from './line-pricing';

const cement = { id: 'i1', name: 'Cement 50kg', retailPriceCents: 78000, wholesalePriceCents: 75000, vipPriceCents: null };
const box = { id: 'p1', itemId: 'i1', unitName: 'Pallet of 10', conversionFactor: 10, priceCents: 750000, isBaseUnit: false };

describe('priceLine', () => {
  it('prices from the catalogue at the price level, never from the request', () => {
    expect(priceLine(cement, { itemId: 'i1', quantity: 2 }, 'RETAIL', null)).toMatchObject({ quantity: 2, totalCents: 156000, catalogCents: 156000, overridden: false });
    expect(priceLine(cement, { itemId: 'i1', quantity: 2 }, 'WHOLESALE', null).totalCents).toBe(150000);
    // VIP has no price: retail.
    expect(priceLine(cement, { itemId: 'i1', quantity: 1 }, 'VIP', null).totalCents).toBe(78000);
  });

  it('sells packs at the pack price and counts them in base units', () => {
    const l = priceLine(cement, { itemId: 'i1', quantity: 2, uomId: 'p1' }, 'RETAIL', box);
    expect(l).toMatchObject({ quantity: 20, totalCents: 1500000, catalogCents: 1500000, name: 'Cement 50kg (2 × Pallet of 10)' });
    expect(l.unitPriceCents).toBe(75000);
    // A pack with no price of its own: base price × size.
    expect(priceLine(cement, { itemId: 'i1', quantity: 1, uomId: 'p1' }, 'RETAIL', { ...box, priceCents: null }).totalCents).toBe(780000);
    expect(() => priceLine(cement, { itemId: 'i1', quantity: 1, uomId: 'p1' }, 'RETAIL', { ...box, itemId: 'other' })).toThrow('pack');
  });

  it('applies a line discount, and marks a changed price as an override', () => {
    expect(priceLine(cement, { itemId: 'i1', quantity: 2, discountPercent: 10 }, 'RETAIL', null)).toMatchObject({ totalCents: 140400, catalogCents: 156000, overridden: false });
    expect(priceLine(cement, { itemId: 'i1', quantity: 1, unitPriceCents: 70000 }, 'RETAIL', null)).toMatchObject({ totalCents: 70000, overridden: true });
    // Sending the catalogue price back is not an override.
    expect(priceLine(cement, { itemId: 'i1', quantity: 1, unitPriceCents: 78000 }, 'RETAIL', null).overridden).toBe(false);
    expect(() => priceLine(cement, { itemId: 'i1', quantity: 1, discountPercent: 140 }, 'RETAIL', null)).toThrow('between 0 and 100');
    expect(() => priceLine(cement, { itemId: 'i1', quantity: 1, unitPriceCents: -5 }, 'RETAIL', null)).toThrow('non-negative');
  });

  it('prices weighed goods by the kilo', () => {
    const meat = { id: 'm', name: 'Beef', retailPriceCents: 70000 };
    expect(priceLine(meat, { itemId: 'm', quantity: 1.25 }, 'RETAIL', null)).toMatchObject({ quantity: 1.25, totalCents: 87500 });
  });
});

describe('approvalNeeded', () => {
  const lines = (pct = 0, override?: number) => [priceLine(cement, { itemId: 'i1', quantity: 10, discountPercent: pct, unitPriceCents: override }, 'RETAIL', null)];

  it('always needs a manager for a changed price', () => {
    expect(approvalNeeded({ lines: lines(0, 60000), saleDiscountCents: 0, explainedDiscountCents: 0, limitPct: null })).toMatch('price was changed');
  });

  it('with no limit, discounts are the cashier\'s call', () => {
    expect(approvalNeeded({ lines: lines(50), saleDiscountCents: 100000, explainedDiscountCents: 0, limitPct: null })).toBeNull();
  });

  it('with a limit, line and sale discounts count together, and promotions and redeemed points do not', () => {
    // 10 bags = KES 7,800; a 10% limit allows KES 780 off.
    expect(approvalNeeded({ lines: lines(5), saleDiscountCents: 0, explainedDiscountCents: 0, limitPct: 10 })).toBeNull();
    expect(approvalNeeded({ lines: lines(5), saleDiscountCents: 50000, explainedDiscountCents: 0, limitPct: 10 })).toMatch('more than the 10%');
    expect(approvalNeeded({ lines: lines(0), saleDiscountCents: 200000, explainedDiscountCents: 200000, limitPct: 10 })).toBeNull();
  });
});

describe('promotionDiscount', () => {
  const promo = { discountType: 'PERCENTAGE', discountValue: 10, minPurchaseCents: 100000, maxDiscountCents: 50000, isActive: true, startDate: new Date('2026-01-01'), endDate: new Date('2027-01-01') };
  it('follows the promotion\'s own rules', () => {
    const now = new Date('2026-11-20');
    expect(promotionDiscount(promo, 300000, now)).toBe(30000);
    expect(promotionDiscount(promo, 900000, now)).toBe(50000);
    expect(promotionDiscount(promo, 50000, now)).toBe(0);
    expect(promotionDiscount({ ...promo, isActive: false }, 300000, now)).toBe(0);
    expect(promotionDiscount(promo, 300000, new Date('2027-02-01'))).toBe(0);
    expect(promotionDiscount(null, 300000, now)).toBe(0);
  });
});

describe('priceLine with a variant', () => {
  const shoe = { id: 's', name: 'Rubber shoe', retailPriceCents: 150000 };
  const v42 = { id: 'v42', itemId: 's', name: 'Size 42', retailPriceCents: 160000, wholesalePriceCents: 140000 };

  it("uses the variant's price for the level and names the line after it", () => {
    expect(priceLine(shoe, { itemId: 's', variantId: 'v42', quantity: 1 }, 'RETAIL', null, v42)).toMatchObject({ variantId: 'v42', name: 'Rubber shoe (Size 42)', totalCents: 160000 });
    expect(priceLine(shoe, { itemId: 's', variantId: 'v42', quantity: 1 }, 'WHOLESALE', null, v42).totalCents).toBe(140000);
    // No VIP price on the variant: its retail price, not the item's.
    expect(priceLine(shoe, { itemId: 's', variantId: 'v42', quantity: 1 }, 'VIP', null, v42).totalCents).toBe(160000);
  });

  it('refuses a variant of another item, or one that was not found', () => {
    expect(() => priceLine(shoe, { itemId: 's', variantId: 'v42', quantity: 1 }, 'RETAIL', null, { ...v42, itemId: 'other' })).toThrow('not set up');
    expect(() => priceLine(shoe, { itemId: 's', variantId: 'v42', quantity: 1 }, 'RETAIL', null, null)).toThrow('not set up');
  });

  it('a line without a variant is unchanged', () => {
    expect(priceLine(shoe, { itemId: 's', quantity: 1 }, 'RETAIL', null).variantId).toBeUndefined();
  });
});
