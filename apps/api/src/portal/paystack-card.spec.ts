import { cardReference, verifyCardPayment } from './paystack-card';

const reply = (body: unknown, ok = true, status = 200) => jest.fn(async () => ({ ok, status, json: async () => body }));
const good = { status: true, data: { status: 'success', amount: 250000, currency: 'KES', reference: 'ON-1-CARD-abc123' } };

describe('verifyCardPayment', () => {
  it('accepts a successful KES charge of at least the order total', async () => {
    const f = reply(good);
    await expect(verifyCardPayment('ON-1-CARD-abc123', 250000, 'sk_test', f)).resolves.toEqual({ paid: true });
    expect(f).toHaveBeenCalledWith('https://api.paystack.co/transaction/verify/ON-1-CARD-abc123', expect.objectContaining({ headers: { Authorization: 'Bearer sk_test' } }));
  });

  it('refuses without a secret key, without calling Paystack', async () => {
    const f = reply(good);
    expect((await verifyCardPayment('ON-1-CARD-abc123', 250000, undefined, f)).paid).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('refuses a short charge, another currency, a failed charge and a different reference', async () => {
    expect((await verifyCardPayment('ON-1-CARD-abc123', 250001, 'sk', reply(good))).reason).toMatch(/less than/);
    expect((await verifyCardPayment('ON-1-CARD-abc123', 250000, 'sk', reply({ ...good, data: { ...good.data, currency: 'USD' } }))).reason).toMatch(/currency/);
    expect((await verifyCardPayment('ON-1-CARD-abc123', 250000, 'sk', reply({ status: true, data: { status: 'failed' } }))).paid).toBe(false);
    expect((await verifyCardPayment('ON-1-CARD-abc123', 250000, 'sk', reply({ ...good, data: { ...good.data, reference: 'other' } }))).reason).toMatch(/something else/);
  });

  it('fails closed when Paystack errors or cannot be reached', async () => {
    expect((await verifyCardPayment('ON-1-CARD-abc123', 1, 'sk', reply({}, false, 500))).paid).toBe(false);
    const boom = jest.fn(async () => { throw new Error('offline'); });
    expect((await verifyCardPayment('ON-1-CARD-abc123', 1, 'sk', boom)).paid).toBe(false);
  });

  it('refuses a reference that could change the URL', async () => {
    const f = reply(good);
    expect((await verifyCardPayment('../../customer', 1, 'sk', f)).paid).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('cardReference', () => {
  it('is the order number, CARD and a random tail', () => {
    expect(cardReference('ON-0042', () => 0.5)).toMatch(/^ON-0042-CARD-[0-9a-z]{6}$/);
  });
});
