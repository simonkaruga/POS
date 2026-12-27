import { normaliseWhatsAppNumber } from './whatsapp-number';

describe('normaliseWhatsAppNumber', () => {
  it('turns the ways Kenyans write a number into wa.me form', () => {
    expect(normaliseWhatsAppNumber('0712 345 678')).toBe('254712345678');
    expect(normaliseWhatsAppNumber('+254 712-345-678')).toBe('254712345678');
    expect(normaliseWhatsAppNumber('254112345678')).toBe('254112345678');
    expect(normaliseWhatsAppNumber('712345678')).toBe('254712345678');
    expect(normaliseWhatsAppNumber('0112345678')).toBe('254112345678');
  });

  it('keeps a number from another country', () => {
    expect(normaliseWhatsAppNumber('+255 712 345 678')).toBe('255712345678');
  });

  it('treats empty as not set', () => {
    expect(normaliseWhatsAppNumber('')).toBeNull();
    expect(normaliseWhatsAppNumber('   ')).toBeNull();
    expect(normaliseWhatsAppNumber(null)).toBeNull();
  });

  it('refuses what cannot be a number', () => {
    expect(() => normaliseWhatsAppNumber('call me')).toThrow('digits');
    expect(() => normaliseWhatsAppNumber('0712 345')).toThrow();
    expect(() => normaliseWhatsAppNumber('25471234567')).toThrow('10 digits');
  });
});
