import { describe, expect, it } from 'vitest';
import { toCsv } from '../csv';

describe('toCsv', () => {
  it('writes a header from every key and a row per record', () => {
    expect(toCsv([{ name: 'Unga', qty: 2 }, { name: 'Sugar', barcode: '123' }])).toBe('name,qty,barcode\r\nUnga,2,\r\nSugar,,123');
  });

  it('adds a KES column beside amounts in cents', () => {
    expect(toCsv([{ totalCents: 116000 }])).toBe('totalCents,total (KES)\r\n116000,1160.00');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(toCsv([{ note: 'Kahawa West, Nairobi', q: 'say "hi"', l: 'a\nb' }])).toBe('note,q,l\r\n"Kahawa West, Nairobi","say ""hi""","a\nb"');
  });

  it('keeps formulas from running but leaves negative numbers alone', () => {
    expect(toCsv([{ a: '=HYPERLINK("x")', b: '-250', c: '+254700' }])).toBe(`a,b,c\r\n"'=HYPERLINK(""x"")",-250,'+254700`);
  });

  it('flattens one level of nesting', () => {
    expect(toCsv([{ id: 'e1', user: { name: 'Wanjiru', role: 'CASHIER' } }])).toBe('id,user.name,user.role\r\ne1,Wanjiru,CASHIER');
  });

  it('is empty for no rows', () => {
    expect(toCsv([])).toBe('');
  });
});
