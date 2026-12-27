import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryMovementType, NegativeStockPolicy } from '@pos/shared';
import { v4 as uuidv4 } from 'uuid';
import type { Prisma } from '@prisma/client';

import { roundQty } from '../common/quantity';
type PrismaTx = Omit<PrismaService, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>;

@Injectable()
export class InventoryService {
  constructor(private prisma: PrismaService) {}

  /** Compute current stock from movement ledger. Never reads a direct count field. */
  async getStockLevel(itemId: string, storeId: string, businessId?: string): Promise<number> {
    const result = await this.prisma.inventoryMovement.aggregate({
      where: { itemId, storeId, ...(businessId ? { businessId } : {}) },
      _sum: { quantity: true },
    });
    return roundQty(result._sum.quantity ?? 0);
  }

  async getStockLevels(
    itemIds: string[],
    storeId: string,
    businessId?: string,
  ): Promise<Map<string, number>> {
    const movements = await this.prisma.inventoryMovement.groupBy({
      by: ['itemId'],
      where: { itemId: { in: itemIds }, storeId, ...(businessId ? { businessId } : {}) },
      _sum: { quantity: true },
    });
    const map = new Map<string, number>();
    for (const m of movements) {
      map.set(m.itemId, roundQty(m._sum.quantity ?? 0));
    }
    return map;
  }

  /** Sum stock across all stores for a business (used when no storeId is scoped, e.g. owner view) */
  async getStockLevelsByBusiness(
    itemIds: string[],
    businessId: string,
  ): Promise<Map<string, number>> {
    if (itemIds.length === 0) return new Map();
    const movements = await this.prisma.inventoryMovement.groupBy({
      by: ['itemId'],
      where: { itemId: { in: itemIds }, businessId },
      _sum: { quantity: true },
    });
    const map = new Map<string, number>();
    for (const m of movements) {
      map.set(m.itemId, roundQty(m._sum.quantity ?? 0));
    }
    return map;
  }

  async checkAndDeductStock(
    itemId: string,
    storeId: string,
    quantity: number,
    saleId: string,
    tx: PrismaTx,
  ): Promise<void> {
    const item = await tx.item.findUnique({
      where: { id: itemId },
    });
    if (!item) throw new BadRequestException(`Item ${itemId} not found`);

    if (!item.trackStock) return; // SERVICE items skip stock tracking

    const stock = await this.getStockLevel(itemId, storeId);
    const policy = item.negativeStockPolicy ?? 'ALLOW';

    if (stock < quantity) {
      if (policy === NegativeStockPolicy.BLOCK) {
        throw new BadRequestException(
          `Insufficient stock for "${item.name}". Available: ${stock}`,
        );
      }
      // WARN or ALLOW → proceed
    }

    await tx.inventoryMovement.create({
      data: {
        offlineId: uuidv4(),
        itemId,
        storeId,
        businessId: item.businessId,
        type: InventoryMovementType.SALE,
        quantity: -quantity,
        saleId,
        source: 'POS',
      },
    });
  }

  async createMovement(
    data: {
      itemId: string;
      storeId: string;
      businessId: string;
      type: InventoryMovementType;
      quantity: number;
      saleId?: string;
      batchId?: string;
      grnId?: string;
      variantId?: string;
      source?: string;
    },
    tx?: PrismaTx,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    await client.inventoryMovement.create({
      data: {
        offlineId: uuidv4(),
        itemId: data.itemId,
        storeId: data.storeId,
        businessId: data.businessId,
        type: data.type,
        quantity: data.quantity,
        saleId: data.saleId,
        batchId: data.batchId,
        grnId: data.grnId,
        variantId: data.variantId,
        source: data.source ?? 'POS',
      },
    });
  }

  async getVariantStockLevel(variantId: string, storeId: string, businessId?: string) {
    const movements = await this.prisma.inventoryMovement.findMany({
      where: { variantId, storeId, ...(businessId ? { businessId } : {}) },
    });
    const stock = roundQty(movements.reduce((s, m) => s + m.quantity, 0));
    return { variantId, storeId, stock };
  }

  async getMovementHistory(
    itemId: string,
    storeId: string,
    limit = 50,
    businessId?: string,
  ): Promise<Prisma.InventoryMovementGetPayload<object>[]> {
    return this.prisma.inventoryMovement.findMany({
      where: { itemId, storeId, ...(businessId ? { businessId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  /**
   * A hand adjustment of stock (a count, a delivery, a breakage). The item must be one of this business's, and a
   * variant one of that item's: the ids come from the client, and a movement against another shop's item would
   * change that shop's count.
   */
  async createAdjustment(data: {
    itemId: string;
    storeId: string;
    businessId: string;
    type: InventoryMovementType;
    quantity: number;
    variantId?: string;
  }): Promise<void> {
    const qty = Number(data.quantity);
    if (!Number.isFinite(qty) || qty === 0) throw new BadRequestException('Enter a quantity other than zero');
    const item = await this.prisma.item.findFirst({ where: { id: data.itemId, businessId: data.businessId }, select: { id: true } });
    if (!item) throw new BadRequestException('Item not found');
    const store = await this.prisma.store.findFirst({ where: { id: data.storeId, businessId: data.businessId }, select: { id: true } });
    if (!store) throw new BadRequestException('Choose the store whose stock this is');
    if (data.variantId) {
      const variant = await this.prisma.itemVariant.findFirst({ where: { id: data.variantId, itemId: item.id }, select: { id: true } });
      if (!variant) throw new BadRequestException('That size or colour is not set up for this item');
    }
    await this.createMovement({
      itemId: item.id,
      storeId: store.id,
      businessId: data.businessId,
      type: data.type,
      quantity: roundQty(qty),
      variantId: data.variantId || undefined,
    });
  }
}
