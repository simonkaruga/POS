import { checkPochiPayments, claimPochiPayments, isMpesaSender, parseMpesaReceivedSms, readForwardedSms } from './pochi';
import { SmsInboxService } from './sms-inbox.service';

const SEND_MONEY = 'TKA4B2C3D4 Confirmed.You have received Ksh1,160.00 from JOHN DOE 0712345678 on 20/11/26 at 10:15 AM  New M-PESA balance is Ksh5,230.00. Earn interest daily on Ziidi MMF,Dial *334#';
const POCHI = 'TKA4B2C3D5 Confirmed. You have received Ksh450.00 from MARY WANJIKU 0722111222 on 20/11/26 at 1:05 PM. New Pochi la Biashara balance is Ksh2,000.00.';
const TILL = 'TKA4B2C3D6 Confirmed. Ksh 300.00 received from 254712***678 PETER OTIENO. on 20/11/26 at 6:40 PM. New Account balance is Ksh9,100.00.';
const SENT = 'TKA4B2C3D7 Confirmed. Ksh500.00 sent to JANE AKINYI 0711000000 on 20/11/26 at 2:00 PM. New M-PESA balance is Ksh4,730.00.';

describe('parseMpesaReceivedSms', () => {
  it('reads Send Money, Pochi la Biashara and Till messages', () => {
    expect(parseMpesaReceivedSms(SEND_MONEY)).toMatchObject({ code: 'TKA4B2C3D4', amountCents: 116000, payerName: 'JOHN DOE', payerPhone: '0712345678' });
    expect(parseMpesaReceivedSms(POCHI)).toMatchObject({ code: 'TKA4B2C3D5', amountCents: 45000, payerName: 'MARY WANJIKU', payerPhone: '0722111222' });
    expect(parseMpesaReceivedSms(TILL)).toMatchObject({ code: 'TKA4B2C3D6', amountCents: 30000, payerName: 'PETER OTIENO', payerPhone: '254712***678' });
  });

  it('reads the time M-PESA gives, as Kenya time', () => {
    expect(parseMpesaReceivedSms(POCHI)?.receivedAt?.toISOString()).toBe('2026-11-20T10:05:00.000Z');
    expect(parseMpesaReceivedSms(SEND_MONEY)?.receivedAt?.toISOString()).toBe('2026-11-20T07:15:00.000Z');
  });

  it('takes the payment, not the balance that follows it', () => {
    expect(parseMpesaReceivedSms(POCHI)?.amountCents).toBe(45000);
  });

  it('ignores money going out, and anything that is not a confirmation', () => {
    expect(parseMpesaReceivedSms(SENT)).toBeNull();
    expect(parseMpesaReceivedSms('Your M-PESA balance is Ksh4,730.00')).toBeNull();
    expect(parseMpesaReceivedSms('Get 1GB for Ksh50 today! Dial *544#')).toBeNull();
    expect(parseMpesaReceivedSms('')).toBeNull();
  });
});

describe('forwarded messages', () => {
  it('finds the text and sender whatever the forwarder app calls them', () => {
    expect(readForwardedSms({ from: 'MPESA', text: POCHI })).toEqual({ text: POCHI, sender: 'MPESA' });
    expect(readForwardedSms({ sender: 'M-PESA', message: POCHI })).toEqual({ text: POCHI, sender: 'M-PESA' });
    expect(readForwardedSms({ key: POCHI })).toEqual({ text: POCHI, sender: null });
    expect(readForwardedSms(POCHI)).toEqual({ text: POCHI, sender: null });
  });

  it('trusts only M-PESA as the sender', () => {
    expect(isMpesaSender('MPESA')).toBe(true);
    expect(isMpesaSender('M-PESA')).toBe(true);
    expect(isMpesaSender('+254712345678')).toBe(false);
    expect(isMpesaSender(null)).toBe(false);
  });
});

function db(opts: { used?: string[]; arrived?: Array<{ id: string; transactionId: string; amountCents: number; status: string }> } = {}) {
  const arrived = opts.arrived ?? [];
  return {
    payment: { findFirst: async ({ where }: any) => (opts.used?.includes(where.reference) ? { sale: { receiptNumber: 'NRB-2026-0000042' } } : null) },
    mpesaC2BTransaction: {
      findFirst: async ({ where }: any) => arrived.find((a) => a.transactionId === where.transactionId) ?? null,
      updateMany: async ({ where, data }: any) => {
        const a = arrived.find((x) => x.id === where.id && x.status === where.status);
        if (!a) return { count: 0 };
        Object.assign(a, data);
        return { count: 1 };
      },
    },
  };
}
const pochi = (reference: string, amountCents = 45000) => [{ method: 'MPESA_POCHI', amountCents, reference }];

describe('checkPochiPayments', () => {
  it('leaves other payment methods alone', async () => {
    expect(await checkPochiPayments(db(), 'b1', true, [{ method: 'CASH', amountCents: 100 }])).toEqual([]);
  });

  it('needs a real M-Pesa code, written however the cashier typed it', async () => {
    await expect(checkPochiPayments(db(), 'b1', false, pochi('12345'))).rejects.toThrow('10 letters and numbers');
    expect(await checkPochiPayments(db(), 'b1', false, pochi(' tka4b2c3d5 '))).toEqual([{ code: 'TKA4B2C3D5', amountCents: 45000, inboxId: null }]);
  });

  it('never lets one code pay for two sales', async () => {
    await expect(checkPochiPayments(db({ used: ['TKA4B2C3D5'] }), 'b1', false, pochi('TKA4B2C3D5'))).rejects.toThrow('already paid for receipt NRB-2026-0000042');
  });

  it('with the SMS inbox on: the money must have arrived, from M-PESA, for at least the amount', async () => {
    const arrived = [
      { id: 'c1', transactionId: 'TKA4B2C3D5', amountCents: 45000, status: 'PENDING' },
      { id: 'c2', transactionId: 'TKA4B2C3D9', amountCents: 45000, status: 'SUSPECT' },
      { id: 'c3', transactionId: 'TKA4B2C3D8', amountCents: 20000, status: 'PENDING' },
    ];
    await expect(checkPochiPayments(db({ arrived }), 'b1', true, pochi('TKA4B2C3DX'))).rejects.toThrow('No M-PESA message');
    await expect(checkPochiPayments(db({ arrived }), 'b1', true, pochi('TKA4B2C3D9'))).rejects.toThrow('did not come from M-PESA');
    await expect(checkPochiPayments(db({ arrived }), 'b1', true, pochi('TKA4B2C3D8'))).rejects.toThrow('less than');
    expect(await checkPochiPayments(db({ arrived }), 'b1', true, pochi('TKA4B2C3D5'))).toEqual([{ code: 'TKA4B2C3D5', amountCents: 45000, inboxId: 'c1' }]);
  });

  it('claims the arrived payment once, so a second till cannot use it', async () => {
    const d = db({ arrived: [{ id: 'c1', transactionId: 'TKA4B2C3D5', amountCents: 45000, status: 'PENDING' }] });
    const checked = await checkPochiPayments(d, 'b1', true, pochi('TKA4B2C3D5'));
    await claimPochiPayments(d, checked, 'sale1', 'u1');
    await expect(claimPochiPayments(d, checked, 'sale2', 'u2')).rejects.toThrow('just used on another till');
  });
});

describe('SmsInboxService.receive', () => {
  function inbox() {
    const rows: any[] = [];
    const business = { id: 'b1', smsInboxToken: 'x'.repeat(32), smsInboxLastAt: null as Date | null };
    const prisma: any = {
      business: {
        findUnique: async ({ where }: any) => (where.smsInboxToken === business.smsInboxToken || where.id === business.id ? business : null),
        update: async ({ data }: any) => Object.assign(business, data),
      },
      mpesaC2BTransaction: {
        findUnique: async ({ where }: any) => rows.find((r) => r.transactionId === where.transactionId) ?? null,
        create: async ({ data }: any) => { rows.push(data); return data; },
      },
    };
    return { svc: new SmsInboxService(prisma), rows, business };
  }

  it('records a real M-PESA message once, and flags one from anyone else', async () => {
    const w = inbox();
    expect(await w.svc.receive('x'.repeat(32), { from: 'MPESA', text: POCHI })).toEqual({ ok: true, result: 'RECORDED', code: 'TKA4B2C3D5', verified: true });
    expect(await w.svc.receive('x'.repeat(32), { from: 'MPESA', text: POCHI })).toEqual({ ok: true, result: 'DUPLICATE', code: 'TKA4B2C3D5' });
    expect(await w.svc.receive('x'.repeat(32), { from: '+254700000000', text: SEND_MONEY })).toMatchObject({ result: 'RECORDED', verified: false });
    expect(w.rows.map((r) => [r.transactionId, r.status, r.transactionType])).toEqual([['TKA4B2C3D5', 'PENDING', 'POCHI_SMS'], ['TKA4B2C3D4', 'SUSPECT', 'POCHI_SMS']]);
    expect(w.business.smsInboxLastAt).toBeInstanceOf(Date);
  });

  it('ignores other SMS and refuses unknown addresses', async () => {
    const w = inbox();
    expect(await w.svc.receive('x'.repeat(32), { from: 'MPESA', text: SENT })).toMatchObject({ result: 'IGNORED' });
    expect(await w.svc.receive('y'.repeat(32), { from: 'MPESA', text: POCHI })).toBeNull();
    expect(w.rows).toHaveLength(0);
  });
});
