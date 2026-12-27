import { describe, it, expect } from 'vitest';
import { toCheckoutLines } from '../checkoutLines';
import type { CartItem } from '../../stores/pos';

const line = (over: Partial<CartItem>): CartItem => ({
  id: 'shoe', name: 'Shoe', quantity: 1, unitPriceCents: 150000, totalCents: 150000, trackStock: true,
  itemType: 'PRODUCT', vatApplicable: true, taxClass: 'B', totApplicable: false, ...over,
});

describe('toCheckoutLines with variants', () => {
  it('sends the real item id and the variant separately', () => {
    const [l] = toCheckoutLines([line({ id: 'shoe::v:v42', variant: { id: 'v42', name: 'Size 42' }, quantity: 2 })]);
    expect(l).toMatchObject({ itemId: 'shoe', variantId: 'v42', quantity: 2 });
    expect(l.uomId).toBeUndefined();
  });

  it('leaves a plain line without a variant', () => {
    expect(toCheckoutLines([line({})])[0].variantId).toBeUndefined();
  });
});

import { usePOSStore } from '../../stores/pos';

describe('addVariantToCart', () => {
  const shoe = { id: 'shoe', name: 'Shoe', type: 'PRODUCT' as const, retailPriceCents: 150000, trackStock: true, currentStock: 30, vatApplicable: true, totApplicable: false };
  const v42 = { id: 'v42', name: 'Size 42', retailPriceCents: 160000, wholesalePriceCents: 140000, trackStock: true, currentStock: 2 };

  it("adds the variant at its own price, keeps sizes apart, and counts repeats", () => {
    usePOSStore.setState({ cart: [], priceLevel: 'RETAIL' });
    const s = usePOSStore.getState();
    s.addVariantToCart(shoe, v42);
    s.addVariantToCart(shoe, v42);
    s.addVariantToCart(shoe, { ...v42, id: 'v40', name: 'Size 40' });
    const cart = usePOSStore.getState().cart;
    expect(cart).toHaveLength(2);
    expect(cart[0]).toMatchObject({ id: 'shoe::v:v42', name: 'Shoe (Size 42)', quantity: 2, unitPriceCents: 160000, totalCents: 320000, currentStock: 2 });
  });

  it('uses the variant price for the wholesale level', () => {
    usePOSStore.setState({ cart: [], priceLevel: 'WHOLESALE' });
    usePOSStore.getState().addVariantToCart(shoe, v42);
    expect(usePOSStore.getState().cart[0].unitPriceCents).toBe(140000);
  });
});
