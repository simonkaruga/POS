import { SalesService } from './sales.service';
import { SaleType } from '@pos/shared';

// A shoe sold by size: each size has its own price and its own count on the shelf.
const shoe = { id: 'shoe', businessId: 'biz', name: 'Rubber shoe', retailPriceCents: 150000, wholesalePriceCents: null, vipPriceCents: null, trackStock: true, trackBatches: false, type: 'PRODUCT' };
const size42 = { id: 'v42', itemId: 'shoe', name: 'Size 42', retailPriceCents: 160000, wholesalePriceCents: null, vipPriceCents: null, trackStock: true };

function setup(policy: 'ALLOW' | 'BLOCK', variantStock = 10) {
  const store = { id: 'store', businessId: 'biz', storeCode: 'S1', receiptSequence: 0, business: { id: 'biz', taxType: 'VAT', serviceChargeRate: 0, negativePolicyDefault: policy } };
  const created: { sale?: any; movements: any[] } = { movements: [] };
  const prisma: any = {
    store: { findUnique: jest.fn().mockResolvedValue(store), update: jest.fn().mockResolvedValue({ ...store, receiptSequence: 1 }) },
    item: { findMany: jest.fn().mockResolvedValue([shoe]) },
    itemVariant: { findMany: jest.fn(async ({ where }: any) => [size42].filter((v) => where.id.in.includes(v.id))) },
    itemUOM: { findMany: jest.fn().mockResolvedValue([]) },
    sale: { count: jest.fn().mockResolvedValue(0), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(async ({ data }: any) => { created.sale = data; return { id: 'sale', receiptNumber: 'S1-1', totalCents: data.totalCents, items: [], payments: [] }; }) },
    inventoryMovement: {
      create: jest.fn(async ({ data }: any) => { created.movements.push(data); return data; }),
      aggregate: jest.fn(async ({ where }: any) => ({ _sum: { quantity: where.variantId ? variantStock : 100 } })),
    },
    batch: { findMany: jest.fn().mockResolvedValue([]) },
    customer: { update: jest.fn(), findFirst: jest.fn() },
    table: { update: jest.fn() },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
  };
  const inventory = {
    getStockLevel: jest.fn().mockResolvedValue(100),
    getVariantStockLevel: jest.fn().mockResolvedValue({ stock: variantStock }),
  };
  const noop = { createEntry: jest.fn().mockResolvedValue(undefined), dispatch: jest.fn().mockResolvedValue(undefined) };
  const svc = new (SalesService as any)(
    prisma, inventory, noop, {}, noop,
    { submitSale: jest.fn().mockResolvedValue(undefined) },
    { createNotification: jest.fn().mockResolvedValue(undefined) },
    { sendToBusinessRoles: jest.fn().mockResolvedValue(undefined), sendToUser: jest.fn().mockResolvedValue(undefined) },
    { emitToStore: jest.fn(), emitSaleCreated: jest.fn() },
    { earnPoints: jest.fn().mockResolvedValue({ points: 0, balance: 0 }) },
    { checkMonthlyTransactionLimit: jest.fn().mockResolvedValue({ allowed: true }) },
  );
  return { svc, prisma, inventory, created };
}

const dto = (quantity: number, payment = 320000) => ({
  storeId: 'store',
  cashierId: 'u1',
  type: SaleType.NORMAL,
  priceLevel: 'RETAIL' as const,
  items: [{ itemId: 'shoe', variantId: 'v42', quantity }],
  payments: [{ method: 'CASH', amountCents: payment }],
  serviceChargeCents: 0,
});

describe('selling a variant', () => {
  it("prices the line at the variant's own price, names it, and takes the stock from that variant", async () => {
    const { svc, created } = setup('ALLOW');
    await (svc as any).createSale('biz', dto(2));
    expect(created.sale.totalCents).toBe(320000);
    expect(created.sale.items.create[0]).toMatchObject({ itemId: 'shoe', variantId: 'v42', name: 'Rubber shoe (Size 42)', quantity: 2 });
    expect(created.movements).toEqual([expect.objectContaining({ itemId: 'shoe', variantId: 'v42', quantity: -2, saleId: 'sale' })]);
  });

  it('refuses a variant that is not one of the item', async () => {
    const { svc } = setup('ALLOW');
    const bad = { ...dto(1), items: [{ itemId: 'shoe', variantId: 'someone-elses', quantity: 1 }] };
    await expect((svc as any).createSale('biz', bad)).rejects.toThrow('not set up for Rubber shoe');
  });

  it('stops at the size on the shelf when oversell is blocked, even with other sizes in stock', async () => {
    const { svc, inventory } = setup('BLOCK', 1);
    await expect((svc as any).createSale('biz', dto(2))).rejects.toThrow('Insufficient stock for Rubber shoe (Size 42)');
    expect(inventory.getVariantStockLevel).toHaveBeenCalledWith('v42', 'store');
  });

  it('sells the last units of a size when they cover the line', async () => {
    const { svc, created } = setup('BLOCK', 2);
    await (svc as any).createSale('biz', dto(2));
    expect(created.movements[0]).toMatchObject({ variantId: 'v42', quantity: -2 });
  });
});
