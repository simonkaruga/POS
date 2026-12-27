/** A size, colour or other version of an item, as GET /items returns it. */
export interface ItemVariant {
  id: string;
  name: string;
  barcode?: string | null;
  sku?: string | null;
  retailPriceCents: number;
  wholesalePriceCents?: number | null;
  vipPriceCents?: number | null;
  trackStock?: boolean;
  currentStock?: number;
}

export type PriceLevel = 'RETAIL' | 'WHOLESALE' | 'VIP';

/** The variant's price for the level, as the server works it out: that level's price, else its retail price. */
export function variantPrice(v: ItemVariant, level: PriceLevel): number {
  if (level === 'WHOLESALE' && v.wholesalePriceCents) return v.wholesalePriceCents;
  if (level === 'VIP' && v.vipPriceCents) return v.vipPriceCents;
  return v.retailPriceCents;
}

/** The cart line for one variant: its own id so sizes stay on separate lines, named after the variant. */
export function variantCartLine(item: { id: string; name: string; barcode?: string }, v: ItemVariant, level: PriceLevel) {
  return {
    id: `${item.id}::v:${v.id}`,
    itemId: item.id,
    variantId: v.id,
    name: `${item.name} (${v.name})`,
    unitPriceCents: variantPrice(v, level),
    barcode: v.barcode ?? item.barcode,
  };
}

/** Is this variant out, by its own count? Only a variant that keeps one can be. */
export function variantIsOut(v: ItemVariant): boolean {
  return !!v.trackStock && (v.currentStock ?? 0) <= 0;
}
