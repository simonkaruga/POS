import { describe, it, expect } from 'vitest';
import { parseCsv, splitCsvLine } from '../customerCsv';

describe('customer CSV import', () => {
  it('keeps a quoted amount with a comma in one cell', () => {
    expect(splitCsvLine('Wanjiru,0711,"1,500"')).toEqual(['Wanjiru', '0711', '1,500']);
    expect(splitCsvLine('"Mama ""Njeri"" Shop",x')).toEqual(['Mama "Njeri" Shop', 'x']);
  });

  it('reads what each customer owes from an Excel export', () => {
    const rows = parseCsv('\uFEFFName,Phone,Email,Credit Limit,Owes\r\nWanjiru,0711,,"5,000","1,500"\r\nOtieno,0722,,,\r\n');
    expect(rows).toEqual([
      { name: 'Wanjiru', phone: '0711', email: undefined, creditLimit: 5000, owes: '1,500' },
      { name: 'Otieno', phone: '0722', email: undefined, creditLimit: undefined, owes: undefined },
    ]);
  });
});
