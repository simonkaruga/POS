import { Injectable, BadRequestException, NotFoundException, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmailService } from '../email/email.service';
import { buildShiftReportEmail, shiftReportRecipients } from './shift-report-email';

/** Payment methods that settle as physical cash in the drawer. */
const CASH_METHODS = ['CASH'];

export interface DrawerSummary {
  totalSalesCents: number;
  salesCount: number;
  transactionCount: number;
  totalVatCents: number;
  cashSalesCents: number;
  mpesaSalesCents: number;
  otherPaymentsCents: number;
  refundsCents: number;
  cashRefundsCents: number;
  expensesCents: number;
  /** Cash taken in outside a sale (a hotel deposit) during the session, by this cashier. */
  cashPayInsCents: number;
  /** Cash paid out outside a sale (a deposit handed back) during the session, by this cashier. */
  cashPayOutsCents: number;
  paymentBreakdown: Array<{ method: string; amountCents: number; count: number }>;
  /** Opening float + cash sales + cash pay-ins − cash refunds − cash paid out − cash pay-outs. This is what should be counted. */
  expectedClosingCents: number;
}

@Injectable()
export class CashDrawerService {
  private readonly logger = new Logger(CashDrawerService.name);

  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    @Optional() private email?: EmailService,
  ) {}

  /**
   * Emails the shift report to whoever the business named in Settings (the owner, the accountant). Runs after the close
   * is saved and never throws: a mail problem must not stop a cashier going home.
   */
  async sendShiftReport(
    session: { businessId: string; storeId: string; cashierId: string; tillNumber?: number | null; openedAt: Date; closedAt: Date | null;
      openingBalanceCents: number; closingBalanceCents: number | null; varianceCents: number | null; notes?: string | null },
    summary: DrawerSummary,
  ): Promise<boolean> {
    if (!this.email) return false;
    try {
      const business = await this.prisma.business.findUnique({
        where: { id: session.businessId },
        select: { name: true, shiftReportEmails: true },
      });
      const to = shiftReportRecipients(business?.shiftReportEmails);
      if (!business || to.length === 0) return false;
      const [store, cashier] = await Promise.all([
        this.prisma.store.findUnique({ where: { id: session.storeId }, select: { name: true } }),
        this.prisma.user.findUnique({ where: { id: session.cashierId }, select: { name: true } }),
      ]);
      const mail = buildShiftReportEmail({
        businessName: business.name,
        storeName: store?.name ?? 'Shop',
        cashierName: cashier?.name ?? 'Cashier',
        tillNumber: session.tillNumber,
        openedAt: session.openedAt,
        closedAt: session.closedAt ?? new Date(),
        openingBalanceCents: session.openingBalanceCents,
        closingBalanceCents: session.closingBalanceCents ?? 0,
        varianceCents: session.varianceCents ?? 0,
        notes: session.notes,
        summary,
      });
      return await this.email.send({ to, ...mail });
    } catch (e) {
      this.logger.warn(`Shift report email for ${session.businessId} failed: ${String(e)}`);
      return false;
    }
  }

  async openSession(data: {
    businessId: string;
    storeId: string;
    cashierId: string;
    openingBalanceCents: number;
    tillNumber?: number;
  }) {
    if (!data.storeId?.trim()) {
      throw new BadRequestException(
        'A store must be selected before opening the drawer',
      );
    }
    if (!data.cashierId?.trim()) {
      throw new BadRequestException('Cashier is required');
    }
    if (!Number.isInteger(data.openingBalanceCents) || data.openingBalanceCents < 0) {
      throw new BadRequestException('Opening balance must be zero or more');
    }

    const store = await this.prisma.store.findFirst({
      where: { id: data.storeId, businessId: data.businessId },
      select: { id: true },
    });
    if (!store) throw new BadRequestException('Store not found in this business');

    // One open drawer per cashier per store — otherwise "current session" is ambiguous
    // and every session double-counts the same sales.
    const openForCashier = await this.prisma.cashDrawerSession.findFirst({
      where: {
        businessId: data.businessId,
        storeId: data.storeId,
        cashierId: data.cashierId,
        status: 'OPEN',
      },
    });
    if (openForCashier) {
      throw new BadRequestException(
        'You already have an open drawer session — close it before opening a new one',
      );
    }

    if (data.tillNumber) {
      const existing = await this.prisma.cashDrawerSession.findFirst({
        where: {
          businessId: data.businessId,
          storeId: data.storeId,
          tillNumber: data.tillNumber,
          status: 'OPEN',
        },
      });
      if (existing) {
        throw new BadRequestException(`Till ${data.tillNumber} is already open`);
      }
    }

    return this.prisma.cashDrawerSession.create({
      data: {
        ...data,
        status: 'OPEN',
        openedAt: new Date(),
      },
    });
  }

  async closeSession(
    sessionId: string,
    data: {
      closingBalanceCents: number;
      /** Ignored when the server can compute it — kept for backwards compatibility. */
      expectedBalanceCents?: number;
      notes?: string;
    },
    businessId: string,
  ) {
    const existing = await this.prisma.cashDrawerSession.findUnique({
      where: { id: sessionId },
    });
    // Another business's session is "not found". PrismaService already scopes by-id reads to the request's tenant; this
    // check keeps that true when the service is called outside a request (jobs, tests).
    if (!existing || existing.businessId !== businessId) throw new NotFoundException('Cash drawer session not found');
    if (existing.status === 'CLOSED') {
      throw new BadRequestException('This session is already closed');
    }

    // Always recompute server-side. Trusting the client's number is how a session
    // ends up with a variance equal to the entire count.
    const summary = await this.buildSummary(existing);
    const expectedBalanceCents = summary.expectedClosingCents;
    const varianceCents = data.closingBalanceCents - expectedBalanceCents;

    const session = await this.prisma.cashDrawerSession.update({
      where: { id: sessionId },
      data: {
        closingBalanceCents: data.closingBalanceCents,
        expectedBalanceCents,
        notes: data.notes,
        varianceCents,
        status: 'CLOSED',
        closedAt: new Date(),
      },
    });

    if (Math.abs(varianceCents) > 500) {
      this.notificationsService
        .notifyCashDiscrepancy(
          session.businessId,
          session.storeId,
          varianceCents,
          session.cashierId,
        )
        .catch(() => {});
    }

    void this.sendShiftReport(session, summary);

    return { ...session, summary };
  }

  async getCurrentSession(cashierId: string, storeId: string, businessId: string) {
    if (!cashierId?.trim() || !storeId?.trim()) return null;
    return this.prisma.cashDrawerSession.findFirst({
      where: { businessId, cashierId, storeId, status: 'OPEN' },
      orderBy: { openedAt: 'desc' },
    });
  }

  async getSessionSummary(sessionId: string, businessId: string) {
    const session = await this.prisma.cashDrawerSession.findUnique({
      where: { id: sessionId },
    });
    if (!session || session.businessId !== businessId) throw new NotFoundException('Cash drawer session not found');

    const summary = await this.buildSummary(session);
    // Flattened alongside `summary` so both the drawer screen and the X-report
    // read the same object without either needing a second request.
    return { session, ...summary, summary, generatedAt: new Date().toISOString() };
  }

  /**
   * Every till currently open, with the cashier's name and live expected cash.
   *
   * CashDrawerSession has no `cashier` relation, so names are resolved with one
   * extra User query rather than a join. The running summary is attached here
   * instead of being fetched per-session by the caller — the mobile oversight
   * screen lists all tills at once, and N+1 requests over a phone connection is
   * the difference between instant and unusable.
   */
  async getActiveSessions(storeId: string | undefined, businessId?: string) {
    if (!storeId && !businessId) return [];
    const sessions = await this.prisma.cashDrawerSession.findMany({
      where: {
        status: 'OPEN',
        ...(storeId ? { storeId } : {}),
        ...(businessId ? { businessId } : {}),
      },
      orderBy: { tillNumber: 'asc' },
    });
    if (sessions.length === 0) return [];

    const cashiers = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(sessions.map((s) => s.cashierId))] } },
      select: { id: true, name: true },
    });
    const nameById = new Map(cashiers.map((c) => [c.id, c.name]));

    const summaries = await Promise.all(sessions.map((s) => this.buildSummary(s)));

    return sessions.map((session, i) => ({
      ...session,
      cashierName: nameById.get(session.cashierId) ?? 'Unknown',
      summary: summaries[i],
      expectedCashCents: summaries[i].expectedClosingCents,
    }));
  }

  /**
   * Everything that moved through this drawer between open and close.
   * Payments are the source of truth for cash (a sale can be split-tendered), and
   * cash refunds / cash expenses are subtracted because they physically leave the till.
   */
  async buildSummary(session: {
    id: string;
    businessId: string;
    storeId: string;
    cashierId: string;
    openingBalanceCents: number;
    openedAt: Date;
    closedAt: Date | null;
  }): Promise<DrawerSummary> {
    const from = session.openedAt;
    const to = session.closedAt ?? new Date();

    const sales = await this.prisma.sale.findMany({
      where: {
        businessId: session.businessId,
        storeId: session.storeId,
        cashierId: session.cashierId,
        status: { in: ['PAID', 'AMENDED', 'CREDIT'] },
        createdAt: { gte: from, lte: to },
      },
      select: {
        id: true,
        totalCents: true,
        vatCents: true,
        payments: { select: { method: true, amountCents: true, reference: true } },
      },
    });

    const totalSalesCents = sales.reduce((s, x) => s + x.totalCents, 0);
    const totalVatCents = sales.reduce((s, x) => s + (x.vatCents ?? 0), 0);

    const breakdown = new Map<string, { amountCents: number; count: number }>();
    // Cash a customer paid later against a credit sale is a pay-in below (it may belong to another day's sale), so
    // it is not counted a second time as one of this sale's payments.
    let settledCashCents = 0;
    for (const sale of sales) {
      for (const p of sale.payments) {
        if (p.reference === 'Credit settlement' && CASH_METHODS.includes(p.method)) settledCashCents += p.amountCents;
        const row = breakdown.get(p.method) ?? { amountCents: 0, count: 0 };
        row.amountCents += p.amountCents;
        row.count += 1;
        breakdown.set(p.method, row);
      }
    }

    const paymentBreakdown = [...breakdown.entries()]
      .map(([method, v]) => ({ method, ...v }))
      .sort((a, b) => b.amountCents - a.amountCents);

    const cashSalesCents = paymentBreakdown
      .filter((p) => CASH_METHODS.includes(p.method))
      .reduce((s, p) => s + p.amountCents, 0) - settledCashCents;
    const mpesaSalesCents = paymentBreakdown
      .filter((p) => p.method.startsWith('MPESA'))
      .reduce((s, p) => s + p.amountCents, 0);
    const otherPaymentsCents =
      paymentBreakdown.reduce((s, p) => s + p.amountCents, 0) -
      cashSalesCents -
      mpesaSalesCents;

    const returns = await this.prisma.return.findMany({
      where: {
        businessId: session.businessId,
        createdAt: { gte: from, lte: to },
        sale: { storeId: session.storeId, cashierId: session.cashierId },
      },
      select: { refundAmountCents: true, refundMethod: true },
    });
    const refundsCents = returns.reduce((s, r) => s + r.refundAmountCents, 0);
    const cashRefundsCents = returns
      .filter((r) => CASH_METHODS.includes(r.refundMethod))
      .reduce((s, r) => s + r.refundAmountCents, 0);

    const expenses = await this.prisma.expense.aggregate({
      where: { cashDrawerSessionId: session.id },
      _sum: { amountCents: true },
    });
    const expensesCents = expenses._sum.amountCents ?? 0;

    // Cash that moved outside a sale: a guest's deposit taken at the desk, or handed back. Only cash is in the drawer.
    const movements = await this.prisma.cashMovement.findMany({
      where: {
        businessId: session.businessId,
        storeId: session.storeId,
        cashierId: session.cashierId,
        method: { in: CASH_METHODS },
        createdAt: { gte: from, lte: to },
      },
      select: { kind: true, amountCents: true },
    });
    const cashPayInsCents = movements.filter((m) => m.kind === 'PAY_IN').reduce((sum, m) => sum + m.amountCents, 0);
    const cashPayOutsCents = movements.filter((m) => m.kind === 'PAY_OUT').reduce((sum, m) => sum + m.amountCents, 0);

    return {
      totalSalesCents,
      salesCount: sales.length,
      transactionCount: sales.length,
      totalVatCents,
      cashSalesCents,
      mpesaSalesCents,
      otherPaymentsCents,
      refundsCents,
      cashRefundsCents,
      expensesCents,
      cashPayInsCents,
      cashPayOutsCents,
      paymentBreakdown,
      expectedClosingCents:
        session.openingBalanceCents + cashSalesCents + cashPayInsCents - cashRefundsCents - expensesCents - cashPayOutsCents,
    };
  }
}
