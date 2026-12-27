import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MpesaService } from '../payments/mpesa.service';
import { SalesService } from '../sales/sales.service';
import { SaleType } from '@pos/shared';
import { normalizeKePhone, kePhoneVariants } from '../common/phone';
import { cardReference, verifyCardPayment } from './paystack-card';

@Injectable()
export class PortalService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private mpesa: MpesaService,
    private sales: SalesService,
  ) {}

  /**
   * Verify an M-Pesa STK result and, if paid, mark the portal order PAID and turn
   * it into a real Sale (inventory + loyalty + eTIMS). Best-effort: a failure to
   * build the Sale never blocks marking the order paid.
   */
  async confirmPayment(orderId: string, checkoutRequestId: string) {
    const order = await this.prisma.deliveryOrder.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentStatus === 'PAID') {
      return { paid: true, orderId, saleId: order.saleId };
    }

    // A successful payment for some other order (or a KES 1 test charge) is not
    // payment for this one: only the checkout we started for this order counts.
    if (!checkoutRequestId || order.paymentRef !== checkoutRequestId) {
      throw new BadRequestException('This payment does not belong to this order');
    }

    // Trust M-Pesa, not the client, before flipping the order to paid.
    const status = await this.mpesa.querySTKStatus(checkoutRequestId);
    if (status.status !== 'paid') {
      return { paid: false, status: status.status, message: status.resultDesc };
    }

    return this.markPaidAndReconcile(order, checkoutRequestId, 'MPESA');
  }

  /**
   * Start paying an online order by card (Visa, Mastercard) in Paystack's popup. Public, like the M-Pesa route, so
   * nothing the client sends about the amount counts: the order's own total is charged, and the reference is
   * remembered on the order so only this attempt can be confirmed for it.
   */
  async startCardPayment(orderNumber: string) {
    if (typeof orderNumber !== 'string' || !orderNumber.trim()) throw new BadRequestException('reference is required');
    const order = await this.prisma.deliveryOrder.findUnique({
      where: { orderNumber },
      select: { id: true, businessId: true, totalCents: true, paymentStatus: true, customerId: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentStatus === 'PAID') throw new BadRequestException('This order is already paid');
    const [biz, customer] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: order.businessId }, select: { paystackPublicKey: true, shortCode: true } }),
      order.customerId ? this.prisma.customer.findUnique({ where: { id: order.customerId }, select: { email: true } }) : null,
    ]);
    if (!biz?.paystackPublicKey || !process.env.PAYSTACK_SECRET_KEY) {
      throw new BadRequestException('This shop does not take cards online yet. Pay with M-Pesa or on delivery.');
    }
    const reference = cardReference(orderNumber);
    await this.prisma.deliveryOrder.update({ where: { id: order.id }, data: { paymentRef: reference } });
    return {
      orderId: order.id,
      publicKey: biz.paystackPublicKey,
      // Paystack sends its receipt here: the customer's own address when they gave one.
      email: customer?.email?.trim() || `shop-${(biz.shortCode ?? order.businessId).toLowerCase()}@avipos.co.ke`,
      amountCents: order.totalCents,
      currency: 'KES',
      reference,
    };
  }

  /** After the popup: ask Paystack whether the card was really charged, and only then mark the order paid. */
  async confirmCardPayment(orderId: string, reference: string) {
    const order = await this.prisma.deliveryOrder.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentStatus === 'PAID') return { paid: true, orderId, saleId: order.saleId };
    if (!reference || order.paymentRef !== reference) throw new BadRequestException('This payment does not belong to this order');
    const check = await verifyCardPayment(reference, order.totalCents, process.env.PAYSTACK_SECRET_KEY);
    if (!check.paid) return { paid: false, message: check.reason };
    return this.markPaidAndReconcile(order, reference, 'CARD');
  }

  /**
   * The payment is confirmed: mark the order paid (and accepted, if it was waiting) and turn it into a real sale,
   * so stock, loyalty and eTIMS follow. Building the sale is best-effort; it never un-pays the order.
   */
  private async markPaidAndReconcile(
    order: { id: string; businessId: string; storeId: string; status: string; saleId: string | null; customerId: string | null; totalCents: number; items: Array<{ itemId: string | null; quantity: number }> },
    reference: string,
    method: 'MPESA' | 'CARD',
  ) {
    const orderId = order.id;
    const checkoutRequestId = reference;
    await this.prisma.deliveryOrder.update({
      where: { id: orderId },
      data: {
        paymentStatus: 'PAID',
        paymentRef: checkoutRequestId,
        ...(order.status === 'PENDING' && { status: 'CONFIRMED', acceptedAt: new Date() }),
      },
    });

    // Reconcile into a Sale when every line maps to a catalog item.
    let saleId: string | null = order.saleId ?? null;
    const lineItems = order.items
      .filter((i) => !!i.itemId)
      .map((i) => ({ itemId: i.itemId as string, quantity: i.quantity }));
    if (!saleId && lineItems.length > 0 && lineItems.length === order.items.length) {
      try {
        const cashier = await this.prisma.user.findFirst({
          where: { businessId: order.businessId, role: 'OWNER' },
          select: { id: true },
        });
        if (cashier) {
          const sale = await this.sales.createSale(order.businessId, {
            storeId: order.storeId,
            cashierId: cashier.id,
            customerId: order.customerId ?? undefined,
            type: SaleType.NORMAL,
            priceLevel: 'RETAIL',
            items: lineItems,
            payments: [{ method, amountCents: order.totalCents, reference: checkoutRequestId }],
          });
          saleId = (sale as { id?: string })?.id ?? null;
          if (saleId) {
            await this.prisma.deliveryOrder.update({ where: { id: orderId }, data: { saleId } });
          }
        }
      } catch {
        // Best-effort reconciliation — the order stays PAID even if Sale build fails.
      }
    }

    return { paid: true, orderId, saleId };
  }

  /** Customer self-service M-Pesa STK push for an order they just placed. */
  async payOrder(dto: { phone: string; amountCents: number; reference: string }) {
    // This route is public, so nothing the client says about the amount or the
    // order can be trusted: charge the order's own total, and remember which
    // checkout belongs to which order so confirmPayment can hold the line.
    if (typeof dto.reference !== 'string' || !dto.reference.trim()) {
      throw new BadRequestException('reference is required');
    }
    const order = await this.prisma.deliveryOrder.findUnique({
      where: { orderNumber: dto.reference },
      select: { id: true, totalCents: true, paymentStatus: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.paymentStatus === 'PAID') throw new BadRequestException('This order is already paid');

    const stk = await this.mpesa.initiateSTKPush({
      phone: dto.phone,
      amountCents: order.totalCents,
      accountReference: dto.reference,
    });
    await this.prisma.deliveryOrder.update({
      where: { id: order.id },
      data: { paymentRef: stk.checkoutRequestId },
    });
    return stk;
  }

  /** Poll the STK result so the app can show paid/failed. */
  async payStatus(checkoutRequestId: string) {
    return this.mpesa.querySTKStatus(checkoutRequestId);
  }

  /**
   * Customer self-service table reservation. Auto-assigns the smallest free
   * table that fits the party at the requested time (customers don't know table
   * ids). A ±2h window counts as a clash, mirroring the POS reservation logic.
   */
  async reserveTable(dto: {
    businessId: string;
    customerName: string;
    phone?: string;
    partySize: number;
    reservationTime: string;
    notes?: string;
  }) {
    const store = await this.prisma.store.findFirst({ where: { businessId: dto.businessId } });
    if (!store) throw new BadRequestException('No store found');

    const when = new Date(dto.reservationTime);
    const tables = await this.prisma.table.findMany({
      where: { storeId: store.id },
      orderBy: { capacity: 'asc' },
    });

    for (const table of tables) {
      if (table.capacity < dto.partySize) continue;
      const clash = await this.prisma.tableReservation.findFirst({
        where: {
          tableId: table.id,
          status: 'CONFIRMED',
          reservationTime: {
            gte: new Date(when.getTime() - 120 * 60000),
            lte: new Date(when.getTime() + 120 * 60000),
          },
        },
      });
      if (clash) continue;

      const reservation = await this.prisma.tableReservation.create({
        data: {
          tableId: table.id,
          customerName: dto.customerName,
          customerPhone: dto.phone,
          partySize: dto.partySize,
          reservationTime: when,
          status: 'CONFIRMED',
          notes: dto.notes,
        },
      });

      if (dto.phone) {
        this.notifications.sendSMS(
          dto.businessId,
          dto.phone,
          `Hi ${dto.customerName}, your table for ${dto.partySize} is confirmed for ${when.toLocaleString('en-KE')} (Table ${table.number}).`,
        ).catch(() => {});
      }

      return { ...reservation, tableNumber: table.number };
    }

    throw new BadRequestException('No tables available at that time. Please try another slot.');
  }

  async getMenu(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      // The WhatsApp number is the one the owner chose to publish for orders.
      select: { name: true, taxType: true, posMode: true, whatsappNumber: true },
    });
    if (!business) return { business: null, categories: [] };

    const store = await this.prisma.store.findFirst({ where: { businessId } });
    if (!store) return { business, categories: [] };

    const items = await this.prisma.item.findMany({
      where: { businessId, storeId: store.id, deletedAt: null },
      select: { id: true, name: true, category: true, type: true, retailPriceCents: true, barcode: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });

    const categoryMap = new Map<string, typeof items>();
    for (const item of items) {
      const cat = item.category ?? 'General';
      if (!categoryMap.has(cat)) categoryMap.set(cat, []);
      categoryMap.get(cat)!.push(item);
    }

    const categories = Array.from(categoryMap.entries()).map(([name, items]) => ({ name, items }));
    return { business, categories };
  }

  async loyaltyLookup(phone: string, businessId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { businessId, phone },
      include: {
        sales: {
          where: { status: { in: ['PAID', 'AMENDED'] } },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { receiptNumber: true, totalCents: true, createdAt: true },
        },
      },
    });

    if (!customer) return { found: false };

    const tiers = await this.prisma.loyaltyTier.findMany({
      where: { businessId },
      orderBy: { minPoints: 'desc' },
    });

    const currentTier = tiers.find((t) => customer.loyaltyPoints >= t.minPoints);

    return {
      found: true,
      customerId: customer.id,
      customerName: customer.name,
      points: customer.loyaltyPoints,
      tier: currentTier ? { name: currentTier.name, color: currentTier.color } : null,
      lastPurchase: customer.sales[0]?.createdAt ?? null,
      recentPurchases: customer.sales,
    };
  }

  async placeOrder(dto: {
    businessId: string;
    customerName: string;
    phone: string;
    address: string;
    items: Array<{ itemId?: string; name: string; quantity: number; priceCents: number }>;
    orderType: 'DELIVERY' | 'PICKUP';
    notes?: string;
  }) {
    if (!dto.items?.length) throw new BadRequestException('Order has no items');

    // Get first store for this business
    const store = await this.prisma.store.findFirst({ where: { businessId: dto.businessId } });
    if (!store) throw new BadRequestException('No store found');

    // Link to the registered customer (created at OTP login) so the order shows
    // up in their authenticated history and earns loyalty when paid. The account holds
    // the canonical 254... number, so a customer who typed 0712... at checkout must
    // still match it.
    const canonicalPhone = normalizeKePhone(dto.phone);
    const customer = dto.phone
      ? await this.prisma.customer.findFirst({
          where: {
            businessId: dto.businessId,
            phone: { in: canonicalPhone ? kePhoneVariants(canonicalPhone) : [dto.phone] },
          },
          select: { id: true },
        })
      : null;

    // Price every line from this business's own catalog. This endpoint is public, so a
    // client-supplied price is just a number someone typed: an order for KES 0.02 was
    // accepted and then charged to M-Pesa at that total.
    const wanted = dto.items.map((i) => i.itemId);
    if (wanted.some((id) => !id)) throw new BadRequestException('Every order line needs an item');
    const catalog = await this.prisma.item.findMany({
      where: { id: { in: wanted as string[] }, businessId: dto.businessId, isActive: true, deletedAt: null },
      select: { id: true, name: true, retailPriceCents: true },
    });
    const lines = dto.items.map((i) => {
      const item = catalog.find((c) => c.id === i.itemId);
      if (!item) throw new BadRequestException('An item on your order is no longer available');
      if (!Number.isFinite(i.quantity) || i.quantity <= 0) {
        throw new BadRequestException(`Quantity of ${item.name} must be greater than zero`);
      }
      return { itemId: item.id, name: item.name, quantity: i.quantity, priceCents: item.retailPriceCents };
    });

    // Totals — prices are VAT-inclusive, so extract the embedded 16% VAT.
    const subtotalCents = lines.reduce((s, i) => s + i.priceCents * i.quantity, 0);
    const taxCents = Math.round(subtotalCents * 16 / 116);

    // Generate order number
    const year = new Date().getFullYear();
    const count = await this.prisma.deliveryOrder.count({
      where: { businessId: dto.businessId, orderNumber: { startsWith: `PRT-${year}` } },
    });
    const seq = String(count + 1).padStart(5, '0');
    const orderNumber = `PRT-${year}-${seq}`;

    const order = await this.prisma.deliveryOrder.create({
      data: {
        businessId: dto.businessId,
        storeId: store.id,
        orderNumber,
        channel: 'PORTAL',
        fulfillmentType: dto.orderType,
        customerId: customer?.id ?? null,
        customerName: dto.customerName,
        customerPhone: dto.phone,
        deliveryAddress: dto.orderType === 'DELIVERY' ? dto.address : 'PICKUP',
        subtotalCents,
        taxCents,
        totalCents: subtotalCents,
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        notes: dto.notes ?? null,
        items: {
          create: lines.map((i) => ({
            itemId: i.itemId,
            name: i.name,
            quantity: i.quantity,
            unitPriceCents: i.priceCents,
            totalCents: i.priceCents * i.quantity,
          })),
        },
      },
    });

    // Send confirmation SMS if AT credentials are configured
    if (dto.phone) {
      this.notifications.sendSMS(
        dto.businessId,
        dto.phone,
        `Hi ${dto.customerName}, your order #${orderNumber} has been received! ${dto.orderType === 'PICKUP' ? 'Ready for pickup shortly.' : 'We will deliver to your address shortly.'}`,
      ).catch(() => {});
    }

    return { orderNumber: order.orderNumber, orderId: order.id, status: 'PENDING', totalCents: subtotalCents };
  }

  /** Legacy phone-based history (kept for the public tracking screen). */
  async getOrderHistory(phone: string, businessId: string) {
    const orders = await this.prisma.deliveryOrder.findMany({
      where: {
        businessId,
        customerPhone: phone,
        orderNumber: { startsWith: 'PRT-' },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: {
        items: { select: { name: true, quantity: true, unitPriceCents: true, totalCents: true } },
      },
    });
    return orders;
  }
}
