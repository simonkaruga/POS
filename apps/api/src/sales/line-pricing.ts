/**
 * How a till line is priced, on the server.
 *
 * Checkout used to take a line's total straight from the request for an ordinary sale, so any signed-in user could ring
 * up any item at any price. It also ignored the till's own price edits, line discounts and packs (a box of 12 went up
 * with its "item::box" cart id and was refused as an unknown item), so those sales failed outright.
 *
 * Now the server prices every line from the catalogue: the price level, the pack price and its size in base units, then
 * the line's discount, then a price override. Overrides, and discounts beyond the business's limit for cashiers, need a
 * manager: one signed in, or a manager PIN checked on the server.
 */
import { BadRequestException } from '@nestjs/common';

export interface ClientLine {
  itemId: string;
  quantity: number;
  /** Sold by a pack (ItemUOM): the quantity is in packs. */
  uomId?: string;
  /** A price per unit (or per pack) other than the catalogue's: a price override. */
  unitPriceCents?: number;
  /** A line discount, percent. */
  discountPercent?: number;
  /** The size, colour or other variant of the item being sold. */
  variantId?: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  retailPriceCents: number;
  wholesalePriceCents?: number | null;
  vipPriceCents?: number | null;
}

export interface Pack {
  id: string;
  itemId: string;
  unitName: string;
  conversionFactor: number;
  priceCents: number | null;
  isBaseUnit: boolean;
}

/** A size, colour or other version of an item, with its own prices. */
export interface Variant {
  id: string;
  itemId: string;
  name: string;
  retailPriceCents: number;
  wholesalePriceCents?: number | null;
  vipPriceCents?: number | null;
}

export interface PricedLine {
  itemId: string;
  variantId?: string;
  name: string;
  /** In base units: what stock, voids and returns count. */
  quantity: number;
  /** Per base unit, after discount and override. */
  unitPriceCents: number;
  totalCents: number;
  /** What the line would cost at the catalogue price (pack price included), before any discount or override. */
  catalogCents: number;
  overridden: boolean;
}

export function levelPrice(item: CatalogItem, level: string): number {
  const key = `${String(level ?? 'RETAIL').toLowerCase()}PriceCents` as keyof CatalogItem;
  const v = item[key];
  return typeof v === 'number' && v > 0 ? v : item.retailPriceCents;
}

export function priceLine(item: CatalogItem, line: ClientLine, level: string, pack: Pack | null, variant: Variant | null = null): PricedLine {
  const qty = Number(line.quantity);
  if (line.variantId && (!variant || variant.id !== line.variantId || variant.itemId !== item.id)) {
    throw new BadRequestException(`That size or colour is not set up for ${item.name}`);
  }
  // A variant sells at its own price for the level; one it has no price for falls back to its retail price.
  const base = variant ? levelPrice({ ...variant, id: variant.id }, level) : levelPrice(item, level);
  const label = variant ? `${item.name} (${variant.name})` : item.name;
  if (line.uomId && (!pack || pack.itemId !== item.id)) throw new BadRequestException(`That pack is not set up for ${item.name}`);
  const factor = pack && !pack.isBaseUnit ? Number(pack.conversionFactor) || 1 : 1;
  // A pack's own price is set for the item; a variant in a pack is its own price times the pack size.
  const packPrice = variant ? null : pack?.priceCents ?? null;
  const catalogUnit = pack && !pack.isBaseUnit ? (packPrice ?? Math.round(base * factor)) : base;

  let unit = catalogUnit;
  let overridden = false;
  if (line.unitPriceCents !== undefined && line.unitPriceCents !== null && Number(line.unitPriceCents) !== catalogUnit) {
    const v = Number(line.unitPriceCents);
    if (!Number.isInteger(v) || v < 0) throw new BadRequestException(`The price for ${item.name} must be a whole, non-negative amount`);
    unit = v;
    overridden = true;
  }
  const pct = line.discountPercent === undefined || line.discountPercent === null ? 0 : Number(line.discountPercent);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new BadRequestException(`The discount on ${item.name} must be between 0 and 100%`);
  const discountedUnit = Math.round(unit * (1 - pct / 100));
  const totalCents = Math.round(qty * discountedUnit);
  const catalogCents = Math.round(qty * catalogUnit);
  const baseQty = Math.round(qty * factor * 1000) / 1000;
  const name = pack && !pack.isBaseUnit ? `${label} (${qty} × ${pack.unitName})` : label;
  return {
    itemId: item.id,
    ...(variant ? { variantId: variant.id } : {}),
    name,
    quantity: baseQty,
    unitPriceCents: baseQty > 0 ? Math.round(totalCents / baseQty) : discountedUnit,
    totalCents,
    catalogCents,
    overridden,
  };
}

export interface ApprovalInput {
  lines: PricedLine[];
  /** The sale-level discount sent by the till (promotion + loyalty + manual). */
  saleDiscountCents: number;
  /** The part of it the server can account for: the promotion's rule and points actually redeemed. */
  explainedDiscountCents: number;
  /** Most a cashier may take off without a manager, percent of the catalogue value. Null: no limit. */
  limitPct: number | null;
}

/** Why this sale needs a manager, or null when it does not. */
export function approvalNeeded(a: ApprovalInput): string | null {
  const catalog = a.lines.reduce((s, l) => s + l.catalogCents, 0);
  if (a.lines.some((l) => l.overridden)) return 'A price was changed on this sale.';
  if (a.limitPct === null || a.limitPct === undefined) return null;
  const lineOff = a.lines.reduce((s, l) => s + Math.max(0, l.catalogCents - l.totalCents), 0);
  const manualOff = Math.max(0, a.saleDiscountCents - a.explainedDiscountCents);
  const off = lineOff + manualOff;
  const allowed = Math.floor((catalog * a.limitPct) / 100);
  if (off > allowed) return `The discount (KES ${(off / 100).toLocaleString('en-KE')}) is more than the ${a.limitPct}% a cashier may give.`;
  return null;
}

/** The legitimate discount of a promotion on this subtotal, by its own rules (what the till also computes). */
export function promotionDiscount(
  p: { discountType: string; discountValue: number; minPurchaseCents: number | null; maxDiscountCents: number | null; isActive: boolean; startDate: Date; endDate: Date } | null,
  subtotalCents: number,
  now = new Date(),
): number {
  if (!p || !p.isActive || p.startDate > now || p.endDate < now) return 0;
  if (p.minPurchaseCents && subtotalCents < p.minPurchaseCents) return 0;
  let d = p.discountType === 'PERCENTAGE' ? Math.round((subtotalCents * p.discountValue) / 100) : p.discountValue;
  if (p.maxDiscountCents && d > p.maxDiscountCents) d = p.maxDiscountCents;
  return Math.max(0, Math.min(d, subtotalCents));
}
