import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { taxClassOf, type TaxClass } from '@pos/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { DirectSaleService, type DirectSaleInput, type DirectSaleResult } from '../sales/direct-sale.service';
import { postDepositJournal } from '../sales/sale-ledger';
import { DEPOSIT_METHODS, refundMethodFor } from '../sales/deposit-register';
import { drawStock } from '../batch/batch-allocation';
import { intInRange, oneOf } from '../common/validate';

/** The cash-drawer reason for money a customer puts down on a layaway. */
export const LAYAWAY_DEPOSIT = 'LAYAWAY_DEPOSIT';

export interface LayawayLine {
  itemId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  taxClass: TaxClass;
}

interface Payment {
  amountCents: number;
  method: string;
  reference?: string | null;
}

interface Actor {
  id: string;
  name?: string;
}

/**
 * Layaway (lay-by): a customer picks goods, pays something down, and pays the rest over time; the goods go home when the
 * last shilling is in.
 *
 * Every deposit is money in on the day it is taken, so it is recorded on the cash drawer and in the books as a deposit
 * the business holds for the customer. The final payment turns the layaway into a real sale at the agreed prices, paid
 * from those deposits: receipt, KRA eTIMS invoice, stock out, Z-report. Cancelling pays the deposits back, less any fee
 * the shop keeps.
 *
 * Before this, a layaway could not be opened from the app at all, kept no record of what was laid away, took every
 * payment as cash outside the drawer, and finishing it produced no sale, no invoice and no stock movement.
 */
@Injectable()
export class LayawayService {
  private readonly logger = new Logger(LayawayService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ledger: LedgerService,
    private directSales: DirectSaleService,
  ) {}

  private payment(p: Partial<Payment> | undefined, max: number, label: string): Payment {
    const amountCents = intInRange(p?.amountCents, label, 1, Math.max(1, max));
    const method = oneOf(String(p?.method ?? '').toUpperCase(), 'Payment method', DEPOSIT_METHODS);
    const reference = String(p?.reference ?? '').trim() || null;
    if (method !== 'CASH' && !reference) throw new BadRequestException('Enter the M-Pesa code, card slip or bank reference for this payment.');
    return { amountCents, method, reference };
  }

  async create(
    businessId: string,
    actor: Actor,
    dto: { storeId: string; customerId: string; items: Array<{ itemId: string; quantity: number }>; deposit: Payment; dueDate?: string; note?: string },
  ) {
    if (!Array.isArray(dto?.items) || dto.items.length === 0) throw new BadRequestException('Add at least one item to the layaway.');
    const [store, customer] = await Promise.all([
      this.prisma.store.findFirst({ where: { id: dto.storeId, businessId }, select: { id: true } }),
      this.prisma.customer.findFirst({ where: { id: dto.customerId, businessId }, select: { id: true, name: true, phone: true } }),
    ]);
    if (!store) throw new BadRequestException('That store is not in this business.');
    if (!customer) throw new BadRequestException('Choose a registered customer: a layaway needs someone to collect from.');

    const ids = [...new Set(dto.items.map((i) => i.itemId))];
    const items = await this.prisma.item.findMany({ where: { id: { in: ids }, businessId, deletedAt: null } });
    const lines: LayawayLine[] = dto.items.map((l) => {
      const item = items.find((i) => i.id === l.itemId);
      if (!item) throw new BadRequestException('One of the items is not in this business.');
      const quantity = Number(l.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100_000) throw new BadRequestException(`Quantity of ${item.name} must be more than zero.`);
      const unitPriceCents = item.retailPriceCents;
      return { itemId: item.id, name: item.name, quantity, unitPriceCents, totalCents: Math.round(unitPriceCents * quantity), taxClass: taxClassOf(item) };
    });
    const totalCents = lines.reduce((s, l) => s + l.totalCents, 0);
    if (totalCents <= 0) throw new BadRequestException('A layaway must be worth something.');
    const deposit = this.payment(dto.deposit, totalCents, 'Deposit (cents)');
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    if (dueDate && Number.isNaN(dueDate.getTime())) throw new BadRequestException('The due date is not a date.');

    const outcome = await this.prisma.$transaction(async (tx) => {
      const layaway = await tx.layaway.create({
        data: {
          offlineId: uuidv4(),
          businessId,
          storeId: store.id,
          customerId: customer.id,
          status: 'ACTIVE',
          totalCents,
          paidCents: 0,
          remainingCents: totalCents,
          items: lines as any,
          dueDate,
          note: String(dto.note ?? '').trim().slice(0, 400) || null,
          createdById: actor.id,
        },
      });
      const paid = await this.takePayment(tx, businessId, actor, { ...layaway, items: lines }, deposit, customer.name);
      await this.audit.createEntry({
        businessId, actor: actor.id, actorType: 'USER', action: 'LAYAWAY_CREATED', entity: 'Layaway', entityId: layaway.id,
        after: { totalCents, depositCents: deposit.amountCents, items: lines.length }, source: 'POS',
      }, tx);
      return paid;
    });
    return this.afterPayment(businessId, outcome);
  }

  async addPayment(layawayId: string, businessId: string, actor: Actor, dto: Partial<Payment>) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const layaway = await tx.layaway.findFirst({ where: { id: layawayId, businessId }, include: { customer: { select: { name: true } } } });
      if (!layaway) throw new NotFoundException('Layaway not found');
      if (layaway.status !== 'ACTIVE') throw new BadRequestException(`This layaway is ${layaway.status.toLowerCase()}.`);
      const pay = this.payment(dto, layaway.remainingCents, 'Payment (cents)');
      return this.takePayment(tx, businessId, actor, { ...layaway, items: layaway.items as unknown as LayawayLine[] }, pay, layaway.customer?.name ?? 'Customer');
    });
    return this.afterPayment(businessId, outcome);
  }

  /** Record one payment (drawer, deposit register) and, if it is the last, ring up the sale. Inside the caller's transaction. */
  private async takePayment(
    tx: any,
    businessId: string,
    actor: Actor,
    layaway: { id: string; storeId: string; customerId: string; paidCents: number; totalCents: number; items: LayawayLine[] },
    pay: Payment,
    customerName: string,
  ): Promise<{ layawayId: string; storeId: string; deposit: { movementId: string; method: string; amountCents: number; who: string }; completed: { result: DirectSaleResult; input: DirectSaleInput } | null; remainingCents: number }> {
    const paidCents = layaway.paidCents + pay.amountCents;
    const remainingCents = layaway.totalCents - paidCents;
    // Conditional on what was paid before, so two desks taking a payment at once cannot both count it.
    const claimed = await tx.layaway.updateMany({
      where: { id: layaway.id, businessId, status: 'ACTIVE', paidCents: layaway.paidCents },
      data: { paidCents, remainingCents },
    });
    if (claimed.count !== 1) throw new BadRequestException('This layaway was just paid on another till. Reload it.');
    await tx.layawayPayment.create({ data: { layawayId: layaway.id, amountCents: pay.amountCents, method: pay.method, reference: pay.reference } });
    const movement = await tx.cashMovement.create({
      data: { businessId, storeId: layaway.storeId, cashierId: actor.id, kind: 'PAY_IN', method: pay.method, amountCents: pay.amountCents, reason: LAYAWAY_DEPOSIT, bookingId: layaway.id, reference: pay.reference ?? undefined },
    });

    let completed: { result: DirectSaleResult; input: DirectSaleInput } | null = null;
    if (remainingCents === 0) {
      const customer = await tx.customer.findFirst({ where: { id: layaway.customerId, businessId }, select: { name: true, phone: true, kraPin: true } });
      const input: DirectSaleInput = {
        businessId,
        storeId: layaway.storeId,
        cashierId: actor.id,
        source: 'LAYAWAY',
        lines: layaway.items.map((l) => ({ itemId: l.itemId, name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, totalCents: l.totalCents, taxClass: l.taxClass })),
        // Paid from the deposits the business has been holding: no new money arrives today.
        payments: [{ method: 'DEPOSIT', amountCents: layaway.totalCents }],
        customerId: layaway.customerId,
        customerName: customer?.name ?? customerName,
        customerPhone: customer?.phone ?? undefined,
        buyerKraPin: customer?.kraPin ?? undefined,
        notes: `Layaway ${layaway.id.slice(0, 8)} completed`,
      };
      const result = await this.directSales.createInTx(tx, input);
      // The goods go home now: take them out of stock against the sale.
      const items = await tx.item.findMany({ where: { id: { in: layaway.items.map((l) => l.itemId) }, businessId }, select: { id: true, name: true, trackStock: true, trackBatches: true } });
      for (const l of layaway.items) {
        const item = items.find((i: any) => i.id === l.itemId);
        if (!item?.trackStock) continue;
        await drawStock(tx, { businessId, storeId: layaway.storeId, itemId: item.id, itemName: item.name, quantity: l.quantity, saleId: result.sale.id, trackBatches: !!item.trackBatches, source: 'LAYAWAY' });
      }
      await tx.layaway.updateMany({ where: { id: layaway.id, businessId }, data: { status: 'COMPLETED', saleId: result.sale.id } });
      completed = { result, input };
    }
    return { layawayId: layaway.id, storeId: layaway.storeId, deposit: { movementId: movement.id, method: pay.method, amountCents: pay.amountCents, who: customerName }, completed, remainingCents };
  }

  private async afterPayment(businessId: string, o: Awaited<ReturnType<LayawayService['takePayment']>>) {
    void postDepositJournal(this.ledger, {
      businessId, storeId: o.storeId, description: `Layaway deposit received: ${o.deposit.who}`, reference: `LAY-${o.deposit.movementId}`,
      move: 'RECEIVED', method: o.deposit.method, amountCents: o.deposit.amountCents, sourceType: LAYAWAY_DEPOSIT,
    }).catch((e: unknown) => this.logger.warn(`Ledger posting for layaway deposit ${o.deposit.movementId} failed: ${String(e)}`));
    let receipt: { saleId: string; receiptNumber: string | null } | null = null;
    if (o.completed) {
      // Books, KRA and the broadcast follow the commit and cannot undo it.
      this.directSales.afterCommit(o.completed.result, o.completed.input);
      receipt = { saleId: o.completed.result.sale.id, receiptNumber: o.completed.result.sale.receiptNumber };
    }
    return { ...(await this.findOne(o.layawayId, businessId)), remainingCents: o.remainingCents, completedSale: receipt };
  }

  /**
   * Call it off: the deposits go back the way they came in, less any fee the shop keeps (agreed with the customer when the
   * layaway was opened).
   */
  async cancel(layawayId: string, businessId: string, actor: Actor, dto: { keepCents?: number; refundMethod?: string; reason?: string }) {
    const layaway = await this.findOne(layawayId, businessId);
    if (layaway.status !== 'ACTIVE') throw new BadRequestException(`This layaway is ${layaway.status.toLowerCase()}.`);
    const keepCents = dto?.keepCents === undefined || dto?.keepCents === null ? 0 : intInRange(dto.keepCents, 'Fee kept (cents)', 0, layaway.paidCents);
    const refundCents = layaway.paidCents - keepCents;
    const who = layaway.customer?.name ?? 'Customer';

    const moves = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.layaway.updateMany({ where: { id: layaway.id, businessId, status: 'ACTIVE', paidCents: layaway.paidCents }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      if (claimed.count !== 1) throw new BadRequestException('This layaway was just changed on another till. Reload it.');
      const method = layaway.paidCents > 0 ? await refundMethodFor(tx, layaway.id, businessId, LAYAWAY_DEPOSIT, dto?.refundMethod) : 'CASH';
      const out: Array<{ id: string; move: 'REFUNDED' | 'FORFEITED'; amountCents: number; method: string }> = [];
      if (refundCents > 0) {
        const r = await tx.cashMovement.create({ data: { businessId, storeId: layaway.storeId, cashierId: actor.id, kind: 'PAY_OUT', method, amountCents: refundCents, reason: `${LAYAWAY_DEPOSIT}_REFUND`, bookingId: layaway.id } });
        out.push({ id: r.id, move: 'REFUNDED', amountCents: refundCents, method });
      }
      if (keepCents > 0) {
        const k = await tx.cashMovement.create({ data: { businessId, storeId: layaway.storeId, cashierId: actor.id, kind: 'FORFEIT', method, amountCents: keepCents, reason: `${LAYAWAY_DEPOSIT}_FORFEIT`, bookingId: layaway.id } });
        out.push({ id: k.id, move: 'FORFEITED', amountCents: keepCents, method });
      }
      await this.audit.createEntry({
        businessId, actor: actor.id, actorType: 'USER', action: 'LAYAWAY_CANCELLED', entity: 'Layaway', entityId: layaway.id,
        after: { refundCents, keepCents, reason: String(dto?.reason ?? '').slice(0, 200) || null }, source: 'POS',
      }, tx);
      return out;
    });
    for (const m of moves) {
      void postDepositJournal(this.ledger, {
        businessId, storeId: layaway.storeId, description: `Layaway deposit ${m.move === 'REFUNDED' ? 'refunded' : 'kept'}: ${who}`, reference: `LAY-${m.id}`,
        move: m.move, method: m.method, amountCents: m.amountCents, sourceType: LAYAWAY_DEPOSIT,
      }).catch((e: unknown) => this.logger.warn(`Ledger posting for layaway ${layaway.id} failed: ${String(e)}`));
    }
    return { ...(await this.findOne(layaway.id, businessId)), refundedCents: refundCents, keptCents: keepCents };
  }

  async findOne(id: string, businessId: string) {
    const layaway = await this.prisma.layaway.findFirst({
      where: { id, businessId },
      include: { customer: { select: { id: true, name: true, phone: true } }, payments: { orderBy: { createdAt: 'asc' } }, sale: { select: { id: true, receiptNumber: true } } },
    });
    if (!layaway) throw new NotFoundException('Layaway not found');
    return layaway;
  }

  async findAll(businessId: string, customerId?: string, status?: string) {
    return this.prisma.layaway.findMany({
      where: { businessId, ...(customerId ? { customerId } : {}), ...(status ? { status } : {}) },
      include: { customer: { select: { id: true, name: true, phone: true } }, payments: { orderBy: { createdAt: 'asc' } }, sale: { select: { id: true, receiptNumber: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }
}
