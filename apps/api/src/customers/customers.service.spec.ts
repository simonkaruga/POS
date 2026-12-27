import { CustomersService } from './customers.service';

function makeCustomer(overrides: Record<string, any> = {}) {
  return { id: 'cust-1', businessId: 'biz-1', name: 'Alice', phone: '0712345678', email: 'alice@example.com', loyaltyPoints: 100, creditBalance: 0, ...overrides };
}

function makePrisma() {
  return {
    customer: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    sale: { findMany: jest.fn().mockResolvedValue([]) },
    layaway: { findMany: jest.fn().mockResolvedValue([]) },
    creditNote: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

function makeService(overrides = {}) {
  const prisma: any = { ...makePrisma(), ...overrides };
  const sales: any = { markCreditPaid: jest.fn().mockResolvedValue({ success: true }) };
  const ledger: any = { autoPost: jest.fn().mockResolvedValue(undefined) };
  const svc = new CustomersService(prisma, sales, ledger);
  return { svc, prisma, sales, ledger };
}

describe('CustomersService', () => {
  describe('create', () => {
    it('creates a customer with the provided data', async () => {
      const customer = makeCustomer();
      const { svc, prisma } = makeService();
      prisma.customer.create.mockResolvedValue(customer);
      const result = await svc.create('biz-1', { name: 'Alice', phone: '0712345678' } as any);
      expect(prisma.customer.create).toHaveBeenCalledTimes(1);
      expect(result.name).toBe('Alice');
    });
  });

  describe('findAll', () => {
    it('returns customers for a businessId', async () => {
      const { svc, prisma } = makeService();
      prisma.customer.findMany.mockResolvedValue([makeCustomer()]);
      const result = await svc.findAll('biz-1');
      expect(result).toHaveLength(1);
      expect(prisma.customer.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ businessId: 'biz-1' }),
      }));
    });

    it('applies search filter when provided', async () => {
      const { svc, prisma } = makeService();
      prisma.customer.findMany.mockResolvedValue([]);
      await svc.findAll('biz-1', 'ali');
      const where = prisma.customer.findMany.mock.calls[0][0].where;
      expect(where.OR).toBeDefined();
    });
  });

  describe('findOne', () => {
    it('returns a customer by id', async () => {
      const customer = makeCustomer();
      const { svc, prisma } = makeService();
      prisma.customer.findFirst.mockResolvedValue(customer);
      const result = await svc.findOne('cust-1', 'biz-1');
      expect(result?.id).toBe('cust-1');
    });

    it('returns null when customer not found', async () => {
      const { svc, prisma } = makeService();
      prisma.customer.findFirst.mockResolvedValue(null);
      const result = await svc.findOne('bad', 'biz-1');
      expect(result).toBeNull();
    });
  });

  describe('getCustomerSegmentation', () => {
    it('returns empty segments when no customers have sales', async () => {
      const { svc, prisma } = makeService();
      prisma.customer.findMany.mockResolvedValue([
        { ...makeCustomer(), sales: [] },
      ]);
      const result = await svc.getCustomerSegmentation('biz-1');
      expect(result.segments).toHaveLength(0);
    });

    it('segments customers with sales into RFM buckets', async () => {
      const { svc, prisma } = makeService();
      const recentDate = new Date(Date.now() - 2 * 86400000);
      prisma.customer.findMany.mockResolvedValue([
        { ...makeCustomer(), sales: [
          { id: 's1', totalCents: 500000, createdAt: recentDate },
          { id: 's2', totalCents: 300000, createdAt: new Date(Date.now() - 5 * 86400000) },
        ]},
      ]);
      const result = await svc.getCustomerSegmentation('biz-1');
      expect(result.customers).toHaveLength(1);
      expect(result.segments.length).toBeGreaterThan(0);
    });
  });

  describe('findDuplicates', () => {
    it('groups customers by phone number', async () => {
      const { svc, prisma } = makeService();
      prisma.customer.findMany.mockResolvedValue([
        makeCustomer({ id: 'c1', phone: '0712345678' }),
        makeCustomer({ id: 'c2', phone: '0712345678' }),
        makeCustomer({ id: 'c3', phone: '0799999999' }),
      ]);
      const result = await svc.findDuplicates('biz-1');
      expect(result.length).toBeGreaterThanOrEqual(1);
    });
  });
});

describe('CustomersService.recordPayment', () => {
  function setup(balanceCents: number, openSales: any[]) {
    const { svc, prisma, sales, ledger } = makeService();
    prisma.customer.findFirst.mockResolvedValue(makeCustomer({ balanceCents }));
    prisma.sale.findMany.mockResolvedValue(openSales);
    prisma.customer.findUnique.mockResolvedValue({ balanceCents: 0 });
    prisma.cashMovement = { create: jest.fn() };
    prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
    return { svc, prisma, sales, ledger };
  }

  it('pays the oldest credit sales first, through the same path as "mark paid"', async () => {
    const { svc, sales, prisma } = setup(-5000, [
      { id: 's1', receiptNumber: 'R1', totalCents: 3000, payments: [{ method: 'CREDIT', amountCents: 3000 }] },
      { id: 's2', receiptNumber: 'R2', totalCents: 2000, payments: [] },
    ]);
    const r = await svc.recordPayment('cust-1', 'biz-1', 4000, undefined, 'mpesa', { id: 'u1', storeId: 'st1' });
    expect(sales.markCreditPaid).toHaveBeenNthCalledWith(1, 's1', 'biz-1', 3000, 'MPESA', { id: 'u1', storeId: 'st1' });
    expect(sales.markCreditPaid).toHaveBeenNthCalledWith(2, 's2', 'biz-1', 1000, 'MPESA', { id: 'u1', storeId: 'st1' });
    expect(r.openingBalancePaidCents).toBe(0);
    expect(prisma.customer.update).not.toHaveBeenCalled();
  });

  it('books what is left against an opening balance: drawer pay-in and the books', async () => {
    const { svc, prisma, ledger } = setup(-5000, []);
    const r = await svc.recordPayment('cust-1', 'biz-1', 2000, undefined, 'CASH', { id: 'u1', storeId: 'st1' });
    expect(r.openingBalancePaidCents).toBe(2000);
    expect(prisma.customer.update).toHaveBeenCalledWith({ where: { id: 'cust-1' }, data: { balanceCents: { increment: 2000 } } });
    expect(prisma.cashMovement.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: 'PAY_IN', method: 'CASH', amountCents: 2000, storeId: 'st1' }) });
    await new Promise((r) => setImmediate(r));
    expect(ledger.autoPost).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'CREDIT_SETTLEMENT' }));
  });

  it('refuses an unknown method or a non-whole amount', async () => {
    const { svc } = setup(-5000, []);
    await expect(svc.recordPayment('cust-1', 'biz-1', 1000, undefined, 'BITCOIN')).rejects.toThrow('Payment method');
    await expect(svc.recordPayment('cust-1', 'biz-1', 10.5)).rejects.toThrow('whole amount');
  });
});

describe('CustomersService.importFromCsv with what customers owe', () => {
  it('sets each debt as a negative balance and books the total as receivables', async () => {
    const { svc, prisma, ledger } = makeService();
    prisma.customer.findFirst.mockResolvedValue(null);
    const r = await svc.importFromCsv('biz-1', [
      { name: 'Wanjiru', phone: '0711', owes: '1,500' },
      { name: 'Otieno', phone: '0722' },
      { name: 'Bad', phone: '0733', owes: 'lots' },
    ]);
    expect(r).toMatchObject({ created: 2, openingDebtCents: 150000 });
    expect(r.errors[0]).toContain('owes');
    expect(prisma.customer.create).toHaveBeenCalledWith({ data: expect.objectContaining({ name: 'Wanjiru', balanceCents: -150000 }) });
    expect(ledger.autoPost).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'OPENING_BALANCE', lines: expect.arrayContaining([expect.objectContaining({ accountCode: '1200', debitCents: 150000 })]) }));
  });
});
