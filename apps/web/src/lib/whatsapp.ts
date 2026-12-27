/**
 * WhatsApp deep links.
 *
 * `wa.me` opens the sender's own WhatsApp with the message pre-filled; they tap send.
 * That matters more than it sounds: the message arrives from the business's real
 * number — the one customers already have saved and reply to — and it needs no Meta
 * Business approval, no dedicated phone line and no per-message fee.
 *
 * The alternative is Meta's Cloud API, which sends server-side with no human tap but
 * requires a number dedicated to the API (it can no longer be used in the WhatsApp app
 * itself) and pre-approved templates. If that is ever wired up, it belongs behind the
 * same call sites as these helpers.
 */

/** Kenyan numbers are typed as 07…, +254…, or 254…; wa.me wants bare digits with the
 *  country code and no leading zero. Returns null when there is nothing dialable. */
export function normalisePhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length < 9) return null;
  if (digits.startsWith('254')) return digits;
  if (digits.startsWith('0')) return `254${digits.slice(1)}`;
  if (digits.length === 9) return `254${digits}`;
  return digits; // already international, some other country
}

/** Browsers cap URL length; a long receipt would otherwise silently fail to open. */
const MAX_MESSAGE_CHARS = 1500;

export function whatsappUrl(phone: string | null | undefined, message: string): string | null {
  const to = normalisePhone(phone);
  if (!to) return null;
  const text = message.length > MAX_MESSAGE_CHARS
    ? `${message.slice(0, MAX_MESSAGE_CHARS - 1)}…`
    : message;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

/**
 * Open WhatsApp with the message ready to send. Returns false when the number is
 * unusable or the browser blocked the popup, so the caller can say so.
 */
export function openWhatsApp(phone: string | null | undefined, message: string): boolean {
  const url = whatsappUrl(phone, message);
  if (!url) return false;
  return window.open(url, '_blank', 'noopener,noreferrer') !== null;
}

export interface ReceiptMessageInput {
  businessName: string;
  receiptNumber: string;
  date: string;
  items: Array<{ name: string; quantity: number; totalCents: number }>;
  subtotalCents?: number;
  discountCents?: number;
  taxCents?: number;
  totalCents: number;
  customerName?: string;
}

const money = (cents: number) =>
  `KES ${(cents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`;

/** Plain text with WhatsApp's *bold* markers — it has to stay readable on a phone. */
export function buildReceiptMessage(r: ReceiptMessageInput): string {
  const lines: string[] = [`*${r.businessName}*`, `Receipt ${r.receiptNumber}`];
  lines.push(new Date(r.date).toLocaleString('en-KE', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }));
  if (r.customerName) lines.push(`For: ${r.customerName}`);
  lines.push('');

  // A long till receipt would blow the URL limit, so show the first lines and count
  // the rest rather than truncating mid-item.
  const shown = r.items.slice(0, 12);
  for (const item of shown) {
    lines.push(`${item.quantity} × ${item.name} — ${money(item.totalCents)}`);
  }
  if (r.items.length > shown.length) {
    lines.push(`…and ${r.items.length - shown.length} more item(s)`);
  }

  lines.push('');
  if (r.discountCents) lines.push(`Discount: -${money(r.discountCents)}`);
  if (r.taxCents) lines.push(`VAT: ${money(r.taxCents)}`);
  lines.push(`*Total: ${money(r.totalCents)}*`);
  lines.push('');
  lines.push('Thank you for your business.');

  return lines.join('\n');
}

// ─── Ordering on WhatsApp ────────────────────────────────────────────────────
//
// Most Kenyan shops already take orders on WhatsApp chats. These messages join that up with the online shop: the
// customer sends the shop their order (with its number, so it can be found on the Online Orders screen), the shop
// replies from there as the order moves, and the owner can post the shop's link to their status or groups.

export interface OrderMessageInput {
  businessName: string;
  orderNumber: string;
  items: Array<{ name: string; quantity: number; totalCents: number }>;
  totalCents: number;
  fulfillment: 'DELIVERY' | 'PICKUP';
  address?: string;
  customerName?: string;
  notes?: string;
}

/** The customer to the shop: "here is my order". */
export function buildOrderMessage(o: OrderMessageInput): string {
  const lines = [`Hello ${o.businessName}, I have placed order *${o.orderNumber}*:`, ''];
  const shown = o.items.slice(0, 15);
  for (const i of shown) lines.push(`${i.quantity} × ${i.name} — ${money(i.totalCents)}`);
  if (o.items.length > shown.length) lines.push(`…and ${o.items.length - shown.length} more item(s)`);
  lines.push('', `*Total: ${money(o.totalCents)}*`);
  lines.push(o.fulfillment === 'PICKUP' ? 'I will pick it up.' : `Deliver to: ${o.address ?? ''}`.trim());
  if (o.notes) lines.push(`Note: ${o.notes}`);
  if (o.customerName) lines.push('', `— ${o.customerName}`);
  return lines.join('\n');
}

export type OrderStage = 'PENDING' | 'CONFIRMED' | 'READY' | 'ASSIGNED' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED' | 'REJECTED';

/** The shop to the customer, worded for where the order is now. */
export function buildOrderUpdateMessage(o: {
  businessName: string;
  orderNumber: string;
  status: string;
  fulfillment: 'DELIVERY' | 'PICKUP';
  customerName?: string;
  totalCents: number;
  etaMinutes?: number | null;
  paid?: boolean;
}): string {
  const hi = o.customerName ? `Hi ${o.customerName.split(' ')[0]}, ` : 'Hi, ';
  const ref = `order *${o.orderNumber}* (${money(o.totalCents)})`;
  const pay = o.paid ? '' : `\nYou can pay by M-Pesa on delivery or in the shop.`;
  let body: string;
  switch (o.status) {
    case 'CONFIRMED':
      body = `${hi}we have your ${ref} and are preparing it.` + (o.etaMinutes ? ` It should be ${o.fulfillment === 'PICKUP' ? 'ready' : 'with you'} in about ${o.etaMinutes} minutes.` : '') + pay;
      break;
    case 'READY':
      body = `${hi}your ${ref} is ready for pickup.` + pay;
      break;
    case 'ASSIGNED':
    case 'IN_TRANSIT':
      body = `${hi}your ${ref} is on the way.` + pay;
      break;
    case 'DELIVERED':
      body = `${hi}thank you for ${o.fulfillment === 'PICKUP' ? 'collecting' : 'receiving'} your ${ref}. Karibu tena!`;
      break;
    case 'REJECTED':
    case 'CANCELLED':
      body = `${hi}sorry, we cannot fulfil your ${ref} right now. Reply here and we will help.`;
      break;
    default:
      body = `${hi}we have received your ${ref} and will confirm it shortly.`;
  }
  return `${body}\n\n— ${o.businessName}`;
}

/** The owner to their customers (WhatsApp status, a group): the shop's link and a taste of what is on it. */
export function buildShopShareMessage(o: {
  businessName: string;
  shopUrl: string;
  items?: Array<{ name: string; priceCents: number }>;
}): string {
  const lines = [`*${o.businessName}* is taking orders online 🛒`, ''];
  const shown = (o.items ?? []).slice(0, 8);
  for (const i of shown) lines.push(`• ${i.name} — ${money(i.priceCents)}`);
  if (shown.length > 0) lines.push('');
  lines.push(`Order here and pay with M-Pesa: ${o.shopUrl}`);
  return lines.join('\n');
}

/** wa.me with no number: WhatsApp asks who to send it to (a contact, a group or the owner's status). */
export function whatsappShareUrl(message: string): string {
  const text = message.length > MAX_MESSAGE_CHARS ? `${message.slice(0, MAX_MESSAGE_CHARS - 1)}…` : message;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
