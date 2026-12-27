import type { CartItem } from '../stores/pos';

/**
 * What the till sends the server for each cart line. The server prices every line itself from the catalogue: this
 * says which item, how many (in packs for a pack line), the line's discount, and the unit price on screen so a price
 * change is visible to the server and can be checked for a manager's approval.
 *
 * Pack lines carry a cart id of "item::pack"; the server needs the real item id and the pack separately (it used to
 * receive the joined id and refused the sale as an unknown item). Variant lines ("item::v:variant") send the variant
 * as its own field, so the server prices it and takes its stock.
 */
export interface CheckoutLine {
  itemId: string;
  quantity: number;
  uomId?: string;
  variantId?: string;
  unitPriceCents?: number;
  discountPercent?: number;
}

export function toCheckoutLines(cart: CartItem[]): CheckoutLine[] {
  return cart.map((i) => {
    const pack = i.selectedUOM && !i.selectedUOM.isBaseUnit ? i.selectedUOM : null;
    return {
      itemId: i.id.split('::')[0],
      quantity: i.quantity,
      ...(pack ? { uomId: pack.id } : {}),
      ...(i.variant ? { variantId: i.variant.id } : {}),
      unitPriceCents: i.unitPriceCents,
      ...(i.discountPercent ? { discountPercent: i.discountPercent } : {}),
    };
  });
}

/** The server refused the sale until a manager approves it (a price change, or a discount above the cashier limit). */
export function needsManagerApproval(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const message = err instanceof Error ? err.message : '';
  return status === 403 && /manager PIN/i.test(message);
}
