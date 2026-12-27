/**
 * The shop's WhatsApp number, as wa.me needs it: country code and digits only (254712345678).
 *
 * Owners type it as 0712 345 678, +254 712 345678 or 254712345678. Kenyan mobile numbers (07…, 01…) are turned into
 * 2547…/2541…; a number already in international form is kept. Empty means "not set". Anything that cannot be a
 * phone number is refused, so a customer's "Order on WhatsApp" button never opens a chat with nobody.
 */
export function normaliseWhatsAppNumber(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  if (!/^[+\d\s().-]+$/.test(text)) throw new Error('Enter the WhatsApp number in digits, e.g. 0712 345 678');
  let digits = text.replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 10) digits = `254${digits.slice(1)}`;
  else if (digits.length === 9 && /^[17]/.test(digits)) digits = `254${digits}`;
  if (digits.startsWith('254') && digits.length !== 12) throw new Error('A Kenyan number has 10 digits, e.g. 0712 345 678');
  if (digits.length < 10 || digits.length > 15) throw new Error('That does not look like a phone number');
  return digits;
}
