import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PortalService } from './portal.service';

// /portal/pay-order and /portal/order/:id/confirm-payment are public, so these
// pin down what the server refuses to take on the client's word.
function build(order: Record<string, unknown> | null, mpesaStatus = 'paid') {
  const prisma = {
    deliveryOrder: {
      findUnique: jest.fn().mockResolvedValue(order),
      update: jest.fn().mockResolvedValue({}),
    },
    user: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const mpesa = {
    initiateSTKPush: jest.fn().mockResolvedValue({ checkoutRequestId: 'ws_CO_real', merchantRequestId: 'm1' }),
    querySTKStatus: jest.fn().mockResolvedValue({ status: mpesaStatus, resultDesc: 'ok' }),
  };
  const svc = new PortalService(prisma as never, {} as never, mpesa as never, {} as never);
  return { svc, prisma, mpesa };
}

describe('PortalService.payOrder', () => {
  it('charges the order total, not the amount the client sent', async () => {
    const { svc, mpesa, prisma } = build({ id: 'o1', totalCents: 500000, paymentStatus: 'UNPAID' });
    await svc.payOrder({ phone: '0712345678', amountCents: 100, reference: 'ORD-1' });
    expect(mpesa.initiateSTKPush).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 500000 }));
    expect(prisma.deliveryOrder.update).toHaveBeenCalledWith({
      where: { id: 'o1' },
      data: { paymentRef: 'ws_CO_real' },
    });
  });

  it('refuses an unknown order reference', async () => {
    const { svc, mpesa } = build(null);
    await expect(svc.payOrder({ phone: '0712345678', amountCents: 100, reference: 'nope' })).rejects.toBeInstanceOf(NotFoundException);
    expect(mpesa.initiateSTKPush).not.toHaveBeenCalled();
  });

  it('refuses to charge an order that is already paid', async () => {
    const { svc, mpesa } = build({ id: 'o1', totalCents: 1000, paymentStatus: 'PAID' });
    await expect(svc.payOrder({ phone: '0712345678', amountCents: 1000, reference: 'ORD-1' })).rejects.toBeInstanceOf(BadRequestException);
    expect(mpesa.initiateSTKPush).not.toHaveBeenCalled();
  });

  it('rejects a missing reference as a 400', async () => {
    const { svc } = build(null);
    await expect(svc.payOrder({ phone: '0712345678', amountCents: 1, reference: undefined as never })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('PortalService.confirmPayment', () => {
  const order = { id: 'o1', businessId: 'b1', storeId: 's1', status: 'PENDING', paymentStatus: 'UNPAID', paymentRef: 'ws_CO_real', items: [], saleId: null };

  it('rejects a receipt from a different checkout without even asking M-Pesa', async () => {
    const { svc, mpesa, prisma } = build(order);
    await expect(svc.confirmPayment('o1', 'ws_CO_someone_elses')).rejects.toBeInstanceOf(BadRequestException);
    expect(mpesa.querySTKStatus).not.toHaveBeenCalled();
    expect(prisma.deliveryOrder.update).not.toHaveBeenCalled();
  });

  it('rejects confirmation for an order that never started a checkout', async () => {
    const { svc } = build({ ...order, paymentRef: null });
    await expect(svc.confirmPayment('o1', 'ws_CO_real')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('marks the order paid when its own checkout succeeded', async () => {
    const { svc, prisma } = build(order);
    await svc.confirmPayment('o1', 'ws_CO_real');
    expect(prisma.deliveryOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentStatus: 'PAID', paymentRef: 'ws_CO_real' }) }),
    );
  });

  it('does not mark the order paid while M-Pesa still says pending', async () => {
    const { svc, prisma } = build(order, 'pending');
    const res = await svc.confirmPayment('o1', 'ws_CO_real');
    expect(res).toMatchObject({ paid: false });
    expect(prisma.deliveryOrder.update).not.toHaveBeenCalled();
  });
});

describe('PortalService.placeOrder', () => {
  function buildOrder(catalog: Array<Record<string, unknown>>, customer: Record<string, unknown> | null = { id: 'c1' }) {
    const prisma = {
      store: { findFirst: jest.fn().mockResolvedValue({ id: 'store-1' }) },
      customer: { findFirst: jest.fn().mockResolvedValue(customer) },
      item: { findMany: jest.fn().mockResolvedValue(catalog) },
      deliveryOrder: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 'o1', orderNumber: data.orderNumber })),
      },
    };
    const notifications = { sendSMS: jest.fn().mockResolvedValue({ success: true }) };
    const svc = new PortalService(prisma as never, notifications as never, {} as never, {} as never);
    return { svc, prisma };
  }
  const base = { businessId: 'b1', customerName: 'A', phone: '0712345678', address: 'x', orderType: 'DELIVERY' as const };

  it('prices the order from the catalog, not from the client', async () => {
    const { svc, prisma } = buildOrder([{ id: 'i1', name: 'Americano', retailPriceCents: 25000 }]);
    const res = await svc.placeOrder({ ...base, items: [{ itemId: 'i1', name: 'Americano', quantity: 2, priceCents: 1 }] });
    expect(res.totalCents).toBe(50000);
    const data = prisma.deliveryOrder.create.mock.calls[0][0].data;
    expect(data.items.create[0]).toMatchObject({ unitPriceCents: 25000, totalCents: 50000 });
  });

  it('refuses a line for an item that is not in this business catalog', async () => {
    const { svc, prisma } = buildOrder([]);
    await expect(svc.placeOrder({ ...base, items: [{ itemId: 'other-biz-item', name: 'x', quantity: 1, priceCents: 1 }] }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.deliveryOrder.create).not.toHaveBeenCalled();
  });

  it('refuses a line with no item id', async () => {
    const { svc } = buildOrder([]);
    await expect(svc.placeOrder({ ...base, items: [{ name: 'x', quantity: 1, priceCents: 1 }] }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses zero and negative quantities, which would lower the total', async () => {
    const { svc } = buildOrder([{ id: 'i1', name: 'Americano', retailPriceCents: 25000 }]);
    for (const quantity of [0, -3, Number.NaN]) {
      await expect(svc.placeOrder({ ...base, items: [{ itemId: 'i1', name: 'Americano', quantity, priceCents: 25000 }] }))
        .rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('finds the account whichever shape of the phone number the customer typed', async () => {
    const { svc, prisma } = buildOrder([{ id: 'i1', name: 'Americano', retailPriceCents: 25000 }]);
    await svc.placeOrder({ ...base, phone: '0712345678', items: [{ itemId: 'i1', name: 'Americano', quantity: 1, priceCents: 25000 }] });
    const where = prisma.customer.findFirst.mock.calls[0][0].where;
    expect(where.phone.in).toEqual(expect.arrayContaining(['254712345678', '0712345678', '+254712345678']));
  });
});

describe('PortalService card payments', () => {
  const order = { id: 'o1', orderNumber: 'ON-7', businessId: 'b1', storeId: 's1', status: 'PENDING', saleId: null, customerId: null, totalCents: 250000, paymentStatus: 'UNPAID', paymentRef: 'ON-7-CARD-abc123', items: [] };
  const realFetch = global.fetch;
  const env = process.env.PAYSTACK_SECRET_KEY;
  afterEach(() => { global.fetch = realFetch; process.env.PAYSTACK_SECRET_KEY = env; });

  function withBusiness(o: Record<string, unknown> | null, publicKey: string | null = 'pk_test_x') {
    const b = build(o);
    (b.prisma as any).business = { findUnique: jest.fn().mockResolvedValue({ paystackPublicKey: publicKey, shortCode: 'MAMA' }) };
    (b.prisma as any).customer = { findUnique: jest.fn().mockResolvedValue(null) };
    return b;
  }

  it("starts a payment for the order's own total and remembers the reference", async () => {
    process.env.PAYSTACK_SECRET_KEY = 'sk_test';
    const { svc, prisma } = withBusiness(order);
    const r = await svc.startCardPayment('ON-7');
    expect(r).toMatchObject({ orderId: 'o1', publicKey: 'pk_test_x', amountCents: 250000, currency: 'KES' });
    expect(r.reference).toMatch(/^ON-7-CARD-/);
    expect(prisma.deliveryOrder.update).toHaveBeenCalledWith({ where: { id: 'o1' }, data: { paymentRef: r.reference } });
  });

  it('says so when the shop has not set up cards', async () => {
    process.env.PAYSTACK_SECRET_KEY = 'sk_test';
    await expect(withBusiness(order, null).svc.startCardPayment('ON-7')).rejects.toThrow('does not take cards');
    delete process.env.PAYSTACK_SECRET_KEY;
    await expect(withBusiness(order).svc.startCardPayment('ON-7')).rejects.toThrow('does not take cards');
  });

  it('refuses a reference that is not this order\'s attempt', async () => {
    const { svc } = withBusiness(order);
    await expect(svc.confirmCardPayment('o1', 'ON-7-CARD-zzzzzz')).rejects.toThrow('does not belong');
  });

  it('marks the order paid only when Paystack confirms the full amount', async () => {
    process.env.PAYSTACK_SECRET_KEY = 'sk_test';
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: true, data: { status: 'success', amount: 249999, currency: 'KES' } }) })) as never;
    const short = withBusiness(order);
    expect(await short.svc.confirmCardPayment('o1', 'ON-7-CARD-abc123')).toMatchObject({ paid: false });
    expect(short.prisma.deliveryOrder.update).not.toHaveBeenCalled();

    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: true, data: { status: 'success', amount: 250000, currency: 'KES' } }) })) as never;
    const full = withBusiness(order);
    expect(await full.svc.confirmCardPayment('o1', 'ON-7-CARD-abc123')).toMatchObject({ paid: true, orderId: 'o1' });
    expect(full.prisma.deliveryOrder.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ paymentStatus: 'PAID', paymentRef: 'ON-7-CARD-abc123', status: 'CONFIRMED' }) }));
  });
});
