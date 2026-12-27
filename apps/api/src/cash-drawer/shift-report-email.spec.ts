import { buildShiftReportEmail, parseShiftReportEmails, shiftReportRecipients } from './shift-report-email';
import { CashDrawerService, type DrawerSummary } from './cash-drawer.service';

const summary = (o: Partial<DrawerSummary> = {}): DrawerSummary => ({
  totalSalesCents: 1250000, salesCount: 42, transactionCount: 42, totalVatCents: 172414, cashSalesCents: 500000,
  mpesaSalesCents: 750000, otherPaymentsCents: 0, refundsCents: 0, cashRefundsCents: 0, expensesCents: 0,
  cashPayInsCents: 0, cashPayOutsCents: 0,
  paymentBreakdown: [{ method: 'CASH', amountCents: 500000, count: 20 }, { method: 'MPESA', amountCents: 750000, count: 22 }],
  expectedClosingCents: 600000, ...o,
});

describe('parseShiftReportEmails', () => {
  it('cleans, lower-cases and de-duplicates the list', () => {
    expect(parseShiftReportEmails(' Owner@Shop.co.ke; accountant@firm.com , owner@shop.co.ke ')).toBe('owner@shop.co.ke, accountant@firm.com');
  });
  it('treats empty as no email', () => {
    expect(parseShiftReportEmails('')).toBeNull();
    expect(parseShiftReportEmails('  , ')).toBeNull();
    expect(parseShiftReportEmails(null)).toBeNull();
  });
  it('names the bad address', () => {
    expect(() => parseShiftReportEmails('ok@x.com, not-an-email')).toThrow('"not-an-email" is not an email address.');
  });
  it('caps the list at five', () => {
    expect(() => parseShiftReportEmails('a@x.com b@x.com c@x.com d@x.com e@x.com f@x.com')).toThrow('Up to 5');
  });
  it('reads stored recipients back', () => {
    expect(shiftReportRecipients('a@x.com, b@y.co.ke')).toEqual(['a@x.com', 'b@y.co.ke']);
    expect(shiftReportRecipients(null)).toEqual([]);
  });
});

describe('buildShiftReportEmail', () => {
  const base = {
    businessName: 'Mama Njeri <Duka>', storeName: 'Main', cashierName: 'Wanjiru', tillNumber: 2,
    openedAt: new Date('2026-11-24T05:00:00Z'), closedAt: new Date('2026-11-24T15:00:00Z'),
    openingBalanceCents: 100000, closingBalanceCents: 590000, varianceCents: -10000, notes: null,
  };

  it('puts the takings and the shortfall in the subject', () => {
    const m = buildShiftReportEmail({ ...base, summary: summary() });
    expect(m.subject).toContain('shift closed by Wanjiru');
    expect(m.subject).toContain('KES 12,500.00 sold');
    expect(m.subject).toContain('cash short KES 100.00');
  });

  it('says nothing about a variance when the cash matches', () => {
    const m = buildShiftReportEmail({ ...base, closingBalanceCents: 600000, varianceCents: 0, summary: summary() });
    expect(m.subject).not.toMatch(/short|over/);
    expect(m.html).toContain('Cash matches');
  });

  it('lists each way customers paid and escapes names', () => {
    const m = buildShiftReportEmail({ ...base, notes: '<script>x</script>', summary: summary() });
    expect(m.html).toContain('M-Pesa (22)');
    expect(m.html).toContain('Cash (20)');
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.text).toContain('M-Pesa: KES 7,500.00');
  });
});

describe('CashDrawerService.sendShiftReport', () => {
  const session = {
    businessId: 'biz-1', storeId: 'store-1', cashierId: 'user-1', tillNumber: 1, openedAt: new Date(), closedAt: new Date(),
    openingBalanceCents: 100000, closingBalanceCents: 600000, varianceCents: 0, notes: null,
  };
  const make = (shiftReportEmails: string | null, send = jest.fn().mockResolvedValue(true)) => {
    const prisma: any = {
      business: { findUnique: jest.fn().mockResolvedValue({ name: 'Duka', shiftReportEmails }) },
      store: { findUnique: jest.fn().mockResolvedValue({ name: 'Main' }) },
      user: { findUnique: jest.fn().mockResolvedValue({ name: 'Wanjiru' }) },
    };
    return { svc: new CashDrawerService(prisma, {} as any, { send } as any), send };
  };

  it('emails everyone named in Settings', async () => {
    const { svc, send } = make('owner@x.com, acc@y.com');
    await expect(svc.sendShiftReport(session, summary())).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: ['owner@x.com', 'acc@y.com'] }));
  });

  it('sends nothing when nobody is named', async () => {
    const { svc, send } = make(null);
    await expect(svc.sendShiftReport(session, summary())).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('never throws when the mail fails', async () => {
    const { svc } = make('owner@x.com', jest.fn().mockRejectedValue(new Error('down')));
    await expect(svc.sendShiftReport(session, summary())).resolves.toBe(false);
  });
});
