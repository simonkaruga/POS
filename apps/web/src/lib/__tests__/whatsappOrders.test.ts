import { describe, it, expect } from 'vitest';
import { buildOrderMessage, buildOrderUpdateMessage, buildShopShareMessage, whatsappShareUrl, whatsappUrl } from '../whatsapp';

describe('WhatsApp ordering messages', () => {
  it('the order the customer sends names the order number, lines, total and where it goes', () => {
    const m = buildOrderMessage({
      businessName: 'Mama Njeri Shop', orderNumber: 'ON-0042', fulfillment: 'DELIVERY', address: 'Kahawa West, Gate B',
      items: [{ name: 'Sugar 2kg', quantity: 2, totalCents: 46000 }], totalCents: 46000, customerName: 'Wanjiru',
    });
    expect(m).toContain('order *ON-0042*');
    expect(m).toContain('2 × Sugar 2kg — KES 460.00');
    expect(m).toContain('*Total: KES 460.00*');
    expect(m).toContain('Deliver to: Kahawa West, Gate B');
    expect(m).toContain('— Wanjiru');
  });

  it('a pickup order says so', () => {
    const m = buildOrderMessage({ businessName: 'S', orderNumber: 'X', fulfillment: 'PICKUP', items: [], totalCents: 0 });
    expect(m).toContain('I will pick it up.');
  });

  it('the shop reply is worded for the stage, with the ETA when given', () => {
    const base = { businessName: 'S', orderNumber: 'ON-1', fulfillment: 'DELIVERY' as const, totalCents: 10000, customerName: 'Otieno Juma' };
    expect(buildOrderUpdateMessage({ ...base, status: 'CONFIRMED', etaMinutes: 30, paid: true })).toBe(
      'Hi Otieno, we have your order *ON-1* (KES 100.00) and are preparing it. It should be with you in about 30 minutes.\n\n— S',
    );
    expect(buildOrderUpdateMessage({ ...base, status: 'IN_TRANSIT', paid: true })).toContain('is on the way');
    expect(buildOrderUpdateMessage({ ...base, status: 'IN_TRANSIT', paid: false })).toContain('pay by M-Pesa');
    expect(buildOrderUpdateMessage({ ...base, fulfillment: 'PICKUP', status: 'READY', paid: true })).toContain('ready for pickup');
    expect(buildOrderUpdateMessage({ ...base, status: 'REJECTED' })).toContain('cannot fulfil');
  });

  it('the share message carries the shop link and a few prices', () => {
    const m = buildShopShareMessage({ businessName: 'S', shopUrl: 'https://x/shop/b1', items: [{ name: 'Milk 500ml', priceCents: 6000 }] });
    expect(m).toContain('• Milk 500ml — KES 60.00');
    expect(m).toContain('https://x/shop/b1');
    expect(whatsappShareUrl(m)).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });

  it('a stored shop number opens a chat with it', () => {
    expect(whatsappUrl('254712345678', 'hi')).toBe('https://wa.me/254712345678?text=hi');
  });
});
