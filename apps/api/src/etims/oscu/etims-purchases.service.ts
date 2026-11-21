import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { EtimsOscuService } from './etims-oscu.service';
import { OscuError } from './oscu-client';
import { kraDateTime } from './oscu-codes';
import { buildPurchasePayload, readSupplierInvoice, OscuOperator } from './oscu-payloads';

/** The first fetch asks KRA for everything ever filed against the PIN. */
const FROM_THE_START = '20000101000000';
const OPEN_STATUSES = ['PENDING', 'FAILED'];

export interface PurchaseSyncResult {
  fetched: number;
  added: number;
}

/**
 * Supplier eTIMS invoices: what suppliers filed on KRA eTIMS against this business's PIN.
 *
 * Since January 2026 KRA checks the expenses in an income-tax return against eTIMS, so a purchase with no eTIMS
 * invoice behind it can be disallowed. This brings every invoice a supplier filed into one inbox
 * (OSCU /selectTrnsPurchaseSalesList), lets the owner confirm it as a purchase at KRA (/insertTrnsPurchase), link it
 * to the purchase order it paid for, and see which goods received have no eTIMS invoice yet, so the supplier can be
 * asked for one before the return is filed.
 *
 * Purchase numbers (invcNo) run 1, 2, 3... per branch, allocated only when a confirmation is about to be sent and handed
 * back if KRA refuses it. Confirmations for one business run one at a time.
 */
@Injectable()
export class EtimsPurchasesService {
  private readonly logger = new Logger(EtimsPurchasesService.name);
  private readonly locks = new Map<string, Promise<unknown>>();
  private sweeping = false;

  constructor(private prisma: PrismaService, private oscu: EtimsOscuService) {}

  private serial<T>(businessId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(businessId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    this.locks.set(businessId, next.catch(() => undefined));
    return next;
  }

  private async liveCredentials(businessId: string) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException('Business not found');
    const creds = this.oscu.credentialsOf(business);
    if (!creds) {
      throw new BadRequestException('Connect this business to KRA eTIMS first (Settings, eTIMS). Supplier invoices come from your live eTIMS account.');
    }
    return { business, creds, identity: { tin: creds.tin, bhfId: creds.bhfId, cmcKey: creds.cmcKey } };
  }

  /** A KRA refusal is the caller's data (400); KRA being unreachable is a gateway problem (502). */
  private kraError(e: unknown): never {
    if (e instanceof OscuError) {
      if (e.retryable) throw new BadGatewayException(`KRA eTIMS could not be reached. Try again in a few minutes. (${e.message})`);
      throw new BadRequestException(e.message);
    }
    throw e;
  }

  // ─── Fetch from KRA ─────────────────────────────────────────────────────────

  /** Ask KRA for invoices filed against this PIN since the last fetch, and keep the new ones. */
  async sync(businessId: string): Promise<PurchaseSyncResult> {
    return this.serial(businessId, async () => {
      const { business, identity } = await this.liveCredentials(businessId);
      const lastReqDt = /^\d{14}$/.test(business.etimsPurchaseLastReqDt ?? '') ? business.etimsPurchaseLastReqDt! : FROM_THE_START;
      let env;
      try {
        env = await this.oscu.client(businessId).call(identity, '/selectTrnsPurchaseSalesList', { lastReqDt });
      } catch (e) {
        this.kraError(e);
      }
      const list: any[] = Array.isArray(env.data?.saleList) ? env.data.saleList : [];

      const pins = [...new Set(list.map((r) => String(r?.spplrTin ?? '').trim().toUpperCase()).filter(Boolean))];
      const suppliers = pins.length
        ? await this.prisma.supplier.findMany({ where: { businessId, kraPin: { in: pins } }, select: { id: true, kraPin: true } })
        : [];
      const supplierByPin = new Map(suppliers.map((s) => [String(s.kraPin).toUpperCase(), s.id]));

      let added = 0;
      for (const raw of list) {
        const head = readSupplierInvoice(raw);
        if (!head) continue;
        const key = { businessId, spplrTin: head.spplrTin, spplrBhfId: head.spplrBhfId, spplrInvcNo: head.spplrInvcNo, rcptTyCd: head.rcptTyCd };
        const exists = await this.prisma.etimsPurchase.findUnique({ where: { businessId_spplrTin_spplrBhfId_spplrInvcNo_rcptTyCd: key }, select: { id: true } });
        if (exists) continue;
        await this.prisma.etimsPurchase.create({
          data: {
            ...key,
            spplrNm: head.spplrNm,
            pmtTyCd: head.pmtTyCd,
            salesDt: head.salesDt,
            cfmDt: parseKraStamp(head.cfmDt),
            totItemCnt: head.totItemCnt,
            totTaxblAmtCents: head.totTaxblAmtCents,
            totTaxAmtCents: head.totTaxAmtCents,
            totAmtCents: head.totAmtCents,
            raw,
            supplierId: supplierByPin.get(head.spplrTin) ?? null,
          },
        });
        added++;
      }

      // Next time ask only for what is newer than KRA's own clock for this answer.
      const resultDt = String(env.resultDt ?? '').replace(/\D/g, '');
      await this.prisma.business.update({
        where: { id: businessId },
        data: { etimsPurchaseLastReqDt: /^\d{14}$/.test(resultDt) ? resultDt : kraDateTime(new Date()) },
      });
      return { fetched: list.length, added };
    });
  }

  /** Every morning, fetch new supplier invoices for each business live on KRA. */
  @Cron('30 6 * * *')
  async morningSweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const live = await this.prisma.business.findMany({ where: { etimsMode: 'PRODUCTION', etimsCredentialsEncrypted: { not: null } }, select: { id: true } });
      for (const b of live) {
        await this.sync(b.id).catch((e) => this.logger.warn(`Supplier invoice fetch for ${b.id} failed: ${e instanceof Error ? e.message : e}`));
      }
    } finally {
      this.sweeping = false;
    }
  }

  // ─── The inbox ──────────────────────────────────────────────────────────────

  async list(businessId: string, status?: string) {
    const where: any = { businessId };
    if (status && status !== 'ALL') where.status = status === 'OPEN' ? { in: OPEN_STATUSES } : status;
    const rows = await this.prisma.etimsPurchase.findMany({ where, orderBy: [{ salesDt: 'desc' }, { createdAt: 'desc' }], take: 500 });
    return rows.map((r) => ({ ...r, lines: linesOf(r.raw) }));
  }

  /**
   * The year at a glance: what is covered by confirmed eTIMS invoices, what still needs a decision, and the goods
   * received from suppliers that no eTIMS invoice has been linked to yet.
   */
  async summary(businessId: string, year = new Date().getFullYear()) {
    const from = `${year}0101`;
    const to = `${year}1231`;
    const rows = await this.prisma.etimsPurchase.groupBy({
      by: ['status'],
      where: { businessId, salesDt: { gte: from, lte: to } },
      _count: { _all: true },
      _sum: { totAmtCents: true, totTaxAmtCents: true },
    });
    const byStatus = Object.fromEntries(rows.map((r) => [r.status, { count: r._count._all, totalCents: r._sum.totAmtCents ?? 0, vatCents: r._sum.totTaxAmtCents ?? 0 }]));
    const blank = { count: 0, totalCents: 0, vatCents: 0 };

    const linked = await this.prisma.etimsPurchase.findMany({
      where: { businessId, purchaseOrderId: { not: null }, status: { not: 'REJECTED' } },
      select: { purchaseOrderId: true },
    });
    const linkedIds = new Set(linked.map((l) => l.purchaseOrderId!));
    const received = await this.prisma.purchaseOrder.findMany({
      where: {
        businessId,
        status: { in: ['RECEIVED', 'PARTIALLY_RECEIVED', 'CLOSED'] },
        grns: { some: { receivedAt: { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) } } },
      },
      select: {
        id: true, poNumber: true, invoiceNumber: true,
        supplier: { select: { id: true, name: true, kraPin: true, phone: true } },
        items: { select: { id: true, agreedPriceCents: true } },
        grns: { select: { receivedAt: true, items: { select: { poItemId: true, quantityReceived: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const uncovered = received
      .filter((po) => !linkedIds.has(po.id))
      .map((po) => {
        const price = new Map(po.items.map((i) => [i.id, i.agreedPriceCents]));
        const valueCents = po.grns.reduce((sum, g) => sum + g.items.reduce((s, gi) => s + Math.round(gi.quantityReceived * (price.get(gi.poItemId) ?? 0)), 0), 0);
        const lastReceived = po.grns.reduce<Date | null>((d, g) => (!d || g.receivedAt > d ? g.receivedAt : d), null);
        return { purchaseOrderId: po.id, poNumber: po.poNumber, supplierInvoiceNumber: po.invoiceNumber, supplier: po.supplier, valueCents, lastReceived };
      });

    return {
      year,
      confirmed: byStatus.CONFIRMED ?? blank,
      pending: { count: (byStatus.PENDING?.count ?? 0) + (byStatus.FAILED?.count ?? 0), totalCents: (byStatus.PENDING?.totalCents ?? 0) + (byStatus.FAILED?.totalCents ?? 0), vatCents: (byStatus.PENDING?.vatCents ?? 0) + (byStatus.FAILED?.vatCents ?? 0) },
      rejected: byStatus.REJECTED ?? blank,
      uncovered: { count: uncovered.length, valueCents: uncovered.reduce((s, u) => s + u.valueCents, 0), orders: uncovered.slice(0, 100) },
      lastFetchedAt: (await this.prisma.business.findUnique({ where: { id: businessId }, select: { etimsPurchaseLastReqDt: true } }))?.etimsPurchaseLastReqDt ?? null,
    };
  }

  private async own(businessId: string, id: string) {
    const row = await this.prisma.etimsPurchase.findFirst({ where: { id, businessId } });
    if (!row) throw new NotFoundException('Supplier invoice not found');
    return row;
  }

  private async assertPurchaseOrder(businessId: string, purchaseOrderId: string | null | undefined): Promise<string | null> {
    if (!purchaseOrderId) return null;
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id: purchaseOrderId, businessId }, select: { id: true } });
    if (!po) throw new BadRequestException('That purchase order is not in this business');
    return po.id;
  }

  // ─── Decisions ──────────────────────────────────────────────────────────────

  /** Confirm the invoice as our purchase at KRA. Optionally link the purchase order it paid for. */
  async confirm(businessId: string, id: string, actor: OscuOperator, opts: { purchaseOrderId?: string | null; note?: string | null } = {}) {
    return this.serial(businessId, async () => {
      const row = await this.own(businessId, id);
      if (row.status === 'CONFIRMED') return row;
      if (row.status === 'REJECTED') throw new BadRequestException('This invoice was marked as not yours. Reopen it before confirming.');
      const purchaseOrderId = opts.purchaseOrderId !== undefined ? await this.assertPurchaseOrder(businessId, opts.purchaseOrderId) : row.purchaseOrderId;
      const { identity } = await this.liveCredentials(businessId);

      const seq = await this.prisma.business.update({ where: { id: businessId }, data: { etimsPchsSeq: { increment: 1 } }, select: { etimsPchsSeq: true } });
      const invcNo = seq.etimsPchsSeq;
      const giveBack = () => this.prisma.business.updateMany({ where: { id: businessId, etimsPchsSeq: invcNo }, data: { etimsPchsSeq: invcNo - 1 } });

      let payload: Record<string, unknown>;
      try {
        payload = buildPurchasePayload({ invcNo, supplierInvoice: row.raw, confirmedAt: new Date(), operator: actor, remark: opts.note ?? null });
      } catch (e) {
        await giveBack();
        const message = e instanceof Error ? e.message : String(e);
        await this.prisma.etimsPurchase.update({ where: { id }, data: { status: 'FAILED', error: message } });
        throw new BadRequestException(message);
      }

      try {
        await this.oscu.client(businessId).call(identity, '/insertTrnsPurchase', payload);
      } catch (e) {
        // Nothing was recorded at KRA, so the number goes back and the invoice stays open.
        await giveBack();
        if (e instanceof OscuError && !e.retryable) {
          await this.prisma.etimsPurchase.update({ where: { id }, data: { status: 'FAILED', error: e.message, purchaseOrderId } });
        }
        this.kraError(e);
      }

      return this.prisma.etimsPurchase.update({
        where: { id },
        data: { status: 'CONFIRMED', invcNo, error: null, purchaseOrderId, note: opts.note ?? row.note, reviewedById: actor.id, reviewedAt: new Date() },
      });
    });
  }

  /**
   * Not ours: a supplier filed it against the wrong PIN, or it was never received. KRA's purchase API has no "reject",
   * so nothing is sent; the owner disputes it with the supplier or on the KRA portal, and it stays out of the totals.
   */
  async reject(businessId: string, id: string, actor: OscuOperator, reason: string) {
    const row = await this.own(businessId, id);
    if (row.status === 'CONFIRMED') throw new BadRequestException('This invoice is already confirmed at KRA.');
    const note = String(reason ?? '').trim();
    if (!note) throw new BadRequestException('Say why it is not yours, so the reason is on record.');
    return this.prisma.etimsPurchase.update({ where: { id }, data: { status: 'REJECTED', note: note.slice(0, 400), reviewedById: actor.id, reviewedAt: new Date() } });
  }

  async reopen(businessId: string, id: string) {
    const row = await this.own(businessId, id);
    if (row.status !== 'REJECTED') throw new BadRequestException('Only an invoice marked as not yours can be reopened.');
    return this.prisma.etimsPurchase.update({ where: { id }, data: { status: 'PENDING', reviewedById: null, reviewedAt: null } });
  }

  /** Link (or unlink) the purchase order an invoice paid for. Allowed after confirmation too: it is our own record. */
  async link(businessId: string, id: string, purchaseOrderId: string | null) {
    await this.own(businessId, id);
    const poId = await this.assertPurchaseOrder(businessId, purchaseOrderId);
    return this.prisma.etimsPurchase.update({ where: { id }, data: { purchaseOrderId: poId } });
  }
}

/** KRA's cfmDt comes as yyyyMMddHHmmss or "YYYY-MM-DD HH:MM:SS" (Kenya time). */
export function parseKraStamp(s: string | null | undefined): Date | null {
  const d = String(s ?? '').replace(/\D/g, '');
  if (d.length < 8) return null;
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(8, 10) || '00'}:${d.slice(10, 12) || '00'}:${d.slice(12, 14) || '00'}+03:00`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The supplier's lines, for showing on screen. */
function linesOf(raw: unknown) {
  const items: any[] = Array.isArray((raw as any)?.itemList) ? (raw as any).itemList : [];
  return items.map((it, i) => ({
    seq: Number(it.itemSeq) || i + 1,
    name: String(it.itemNm ?? ''),
    qty: Number(it.qty) || 0,
    unit: String(it.qtyUnitCd ?? ''),
    priceKes: Number(it.prc) || 0,
    taxType: String(it.taxTyCd ?? ''),
    totalKes: Number(it.totAmt) || 0,
  }));
}
