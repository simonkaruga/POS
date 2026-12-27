import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { intInRange, optionalText } from '../common/validate';

const MAX_PRICE_PER_LITRE_CENTS = 100_000; // KES 1,000 a litre
const KENYA_OFFSET_MS = 3 * 3600_000;

/**
 * The next time EPRA's monthly pump prices take effect: 00:00 Kenya time on the 15th (this month's if it is still ahead,
 * else next month's).
 */
export function nextEpraEffectiveAt(now = new Date()): Date {
  const k = new Date(now.getTime() + KENYA_OFFSET_MS); // Kenya wall clock, read through UTC getters
  let y = k.getUTCFullYear();
  let m = k.getUTCMonth();
  const candidate = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 15, 0, 0, 0) - KENYA_OFFSET_MS);
  let at = candidate(y, m);
  if (at.getTime() <= now.getTime()) {
    m += 1;
    if (m > 11) { m = 0; y += 1; }
    at = candidate(y, m);
  }
  return at;
}

/**
 * Pump prices. EPRA publishes Kenya's maximum pump prices for each month, effective at midnight on the 15th; a station
 * that has to edit every grade at 00:01 either stays up or sells the first hours at the wrong price. Changes are scheduled
 * here and applied on the minute; every change, scheduled or immediate, is kept as the grade's price history.
 */
@Injectable()
export class FuelPriceService {
  private readonly logger = new Logger(FuelPriceService.name);
  private applying = false;

  constructor(private prisma: PrismaService) {}

  async list(businessId: string, storeId?: string) {
    return this.prisma.fuelPriceChange.findMany({
      where: { businessId, ...(storeId ? { storeId } : {}) },
      orderBy: [{ effectiveAt: 'desc' }],
      take: 200,
    });
  }

  /** Schedule new prices for one or more grades. With no time given: the next EPRA date. A time already past applies now. */
  async schedule(
    businessId: string,
    actorId: string,
    dto: { changes: Array<{ gradeId: string; newPriceCents: number }>; effectiveAt?: string; note?: string },
  ) {
    if (!Array.isArray(dto?.changes) || dto.changes.length === 0) throw new BadRequestException('Give at least one grade and its new price.');
    const effectiveAt = dto.effectiveAt ? new Date(dto.effectiveAt) : nextEpraEffectiveAt();
    if (Number.isNaN(effectiveAt.getTime())) throw new BadRequestException('The effective time is not a date.');
    const note = optionalText(dto.note, 'Note', 200) ?? null;
    const grades = await this.prisma.fuelGrade.findMany({ where: { id: { in: dto.changes.map((c) => c.gradeId) }, businessId } });

    const rows = [];
    for (const c of dto.changes) {
      const grade = grades.find((g) => g.id === c.gradeId);
      if (!grade) throw new NotFoundException('Grade not found');
      const newPriceCents = intInRange(c.newPriceCents, `New price for ${grade.name}`, 1, MAX_PRICE_PER_LITRE_CENTS);
      // One pending change per grade and time: scheduling again replaces it.
      await this.prisma.fuelPriceChange.updateMany({ where: { businessId, gradeId: grade.id, status: 'SCHEDULED', effectiveAt }, data: { status: 'CANCELLED' } });
      rows.push(await this.prisma.fuelPriceChange.create({
        data: { businessId, storeId: grade.storeId, gradeId: grade.id, oldPriceCents: grade.pricePerLitreCents, newPriceCents, effectiveAt, note, createdById: actorId },
      }));
    }
    if (effectiveAt.getTime() <= Date.now()) await this.applyDue(businessId);
    return this.prisma.fuelPriceChange.findMany({ where: { id: { in: rows.map((r) => r.id) } } });
  }

  async cancel(businessId: string, id: string) {
    const r = await this.prisma.fuelPriceChange.updateMany({ where: { id, businessId, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } });
    if (r.count !== 1) throw new BadRequestException('Only a scheduled change that has not happened yet can be cancelled.');
    return { id, status: 'CANCELLED' };
  }

  /** A price changed on the spot (editing the grade): kept in the history too. */
  async recordImmediate(businessId: string, grade: { id: string; storeId: string }, oldPriceCents: number, newPriceCents: number, actorId?: string) {
    if (oldPriceCents === newPriceCents) return;
    const now = new Date();
    await this.prisma.fuelPriceChange.create({
      data: { businessId, storeId: grade.storeId, gradeId: grade.id, oldPriceCents, newPriceCents, effectiveAt: now, status: 'APPLIED', appliedAt: now, createdById: actorId ?? null, note: 'Changed on the grade' },
    });
  }

  /** Every minute: put due prices on the pumps (and on the item each grade is invoiced as). */
  @Cron('* * * * *')
  async tick(): Promise<void> {
    if (this.applying) return;
    this.applying = true;
    try {
      await this.applyDue();
    } catch (e) {
      this.logger.warn(`Applying scheduled fuel prices failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      this.applying = false;
    }
  }

  async applyDue(businessId?: string, now = new Date()): Promise<number> {
    const due = await this.prisma.fuelPriceChange.findMany({
      where: { status: 'SCHEDULED', effectiveAt: { lte: now }, ...(businessId ? { businessId } : {}) },
      orderBy: { effectiveAt: 'asc' },
    });
    let applied = 0;
    for (const c of due) {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.fuelPriceChange.updateMany({ where: { id: c.id, status: 'SCHEDULED' }, data: { status: 'APPLIED', appliedAt: now } });
        if (claimed.count !== 1) return;
        const grade = await tx.fuelGrade.findFirst({ where: { id: c.gradeId, businessId: c.businessId } });
        if (!grade) return;
        await tx.fuelPriceChange.updateMany({ where: { id: c.id }, data: { oldPriceCents: grade.pricePerLitreCents } });
        await tx.fuelGrade.updateMany({ where: { id: grade.id, businessId: c.businessId }, data: { pricePerLitreCents: c.newPriceCents } });
        if (grade.itemId) await tx.item.updateMany({ where: { id: grade.itemId, businessId: c.businessId }, data: { retailPriceCents: c.newPriceCents } });
        applied++;
      });
    }
    return applied;
  }
}
