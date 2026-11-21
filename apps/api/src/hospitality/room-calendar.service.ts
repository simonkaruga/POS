import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { assertSafeCalendarUrl, buildIcs, fetchCalendar, parseIcs } from './room-calendar';

const ACTIVE_BOOKING_STATUSES = ['RESERVED', 'CHECKED_IN'];

/**
 * Room calendar sync with Airbnb, Booking.com and other channels, over iCal.
 *
 * Each room has a private calendar address the channels import, so a booking taken at the desk closes those dates
 * online. Each channel's own calendar address is fetched here every 30 minutes, and its bookings block the room, so the
 * desk cannot sell a night that was sold online. (The older "channel manager" only received bookings pushed to it.)
 */
@Injectable()
export class RoomCalendarService {
  private readonly logger = new Logger(RoomCalendarService.name);
  private syncing = false;

  constructor(private prisma: PrismaService) {}

  private async room(businessId: string, roomId: string) {
    const room = await this.prisma.hotelRoom.findFirst({ where: { id: roomId, businessId } });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  private async ensureToken(room: { id: string; businessId: string; icalToken: string | null }): Promise<string> {
    if (room.icalToken) return room.icalToken;
    const token = randomBytes(18).toString('base64url');
    await this.prisma.hotelRoom.updateMany({ where: { id: room.id, businessId: room.businessId }, data: { icalToken: token } });
    return token;
  }

  /** Every room, its calendar address and the channels it imports. */
  async overview(businessId: string) {
    const rooms = await this.prisma.hotelRoom.findMany({
      where: { businessId },
      orderBy: { number: 'asc' },
      include: { calendarFeeds: { orderBy: { createdAt: 'asc' }, include: { _count: { select: { blocks: true } } } } },
    });
    const out = [];
    for (const r of rooms) {
      const token = await this.ensureToken(r);
      out.push({
        id: r.id, number: r.number, type: r.type,
        exportPath: `/hotel-calendar/${token}.ics`,
        feeds: r.calendarFeeds.map((f) => ({ id: f.id, name: f.name, url: f.url, lastSyncedAt: f.lastSyncedAt, lastError: f.lastError, blocks: f._count.blocks, exportPath: `/hotel-calendar/${token}.ics?exclude=${f.id}` })),
      });
    }
    return out;
  }

  async addFeed(businessId: string, roomId: string, dto: { name?: string; url: string }) {
    const room = await this.room(businessId, roomId);
    try { await assertSafeCalendarUrl(dto?.url); } catch (e) { throw new BadRequestException(e instanceof Error ? e.message : String(e)); }
    const name = String(dto?.name ?? '').trim().slice(0, 40) || 'Channel';
    const feed = await this.prisma.roomCalendarFeed.create({ data: { businessId, roomId: room.id, name, url: dto.url.trim() } });
    await this.syncFeed(feed.id).catch(() => undefined);
    return this.prisma.roomCalendarFeed.findFirst({ where: { id: feed.id, businessId } });
  }

  async removeFeed(businessId: string, feedId: string) {
    const r = await this.prisma.roomCalendarFeed.deleteMany({ where: { id: feedId, businessId } });
    if (r.count !== 1) throw new NotFoundException('Calendar not found');
    return { id: feedId, removed: true };
  }

  /** A new private address for the room (the old one stops working: re-paste it into each channel). */
  async rotateToken(businessId: string, roomId: string) {
    const room = await this.room(businessId, roomId);
    await this.prisma.hotelRoom.updateMany({ where: { id: room.id, businessId }, data: { icalToken: randomBytes(18).toString('base64url') } });
    return this.overview(businessId);
  }

  /** Fetch one channel calendar and rebuild its blocks. */
  async syncFeed(feedId: string, fetchImpl?: typeof fetch): Promise<{ events: number }> {
    const feed = await this.prisma.roomCalendarFeed.findFirst({ where: { id: feedId } });
    if (!feed) throw new NotFoundException('Calendar not found');
    try {
      const events = parseIcs(await fetchCalendar(feed.url, fetchImpl));
      const horizon = new Date(Date.now() - 2 * 24 * 3600_000);
      const current = events.filter((e) => e.end > horizon);
      await this.prisma.$transaction(async (tx) => {
        await tx.roomCalendarBlock.deleteMany({ where: { feedId: feed.id, uid: { notIn: current.map((e) => e.uid) } } });
        for (const e of current) {
          await tx.roomCalendarBlock.upsert({
            where: { feedId_uid: { feedId: feed.id, uid: e.uid } },
            create: { businessId: feed.businessId, roomId: feed.roomId, feedId: feed.id, uid: e.uid, summary: e.summary, startDate: e.start, endDate: e.end },
            update: { summary: e.summary, startDate: e.start, endDate: e.end },
          });
        }
        await tx.roomCalendarFeed.updateMany({ where: { id: feed.id }, data: { lastSyncedAt: new Date(), lastError: null } });
      });
      return { events: current.length };
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      await this.prisma.roomCalendarFeed.updateMany({ where: { id: feed.id }, data: { lastError: message } });
      throw new BadRequestException(`Could not read the ${feed.name} calendar: ${message}`);
    }
  }

  async syncRoom(businessId: string, roomId: string) {
    await this.room(businessId, roomId);
    const feeds = await this.prisma.roomCalendarFeed.findMany({ where: { businessId, roomId } });
    const results = [];
    for (const f of feeds) {
      results.push(await this.syncFeed(f.id).then((r) => ({ feed: f.name, ...r, ok: true })).catch((e) => ({ feed: f.name, ok: false, error: e instanceof Error ? e.message : String(e) })));
    }
    return results;
  }

  @Cron('*/30 * * * *')
  async sweep(): Promise<void> {
    if (this.syncing) return;
    this.syncing = true;
    try {
      const feeds = await this.prisma.roomCalendarFeed.findMany({ select: { id: true } });
      for (const f of feeds) await this.syncFeed(f.id).catch(() => undefined);
    } finally {
      this.syncing = false;
    }
  }

  /**
   * The room's calendar for a channel to import. Faida's own stays, plus what the other channels booked (so Booking.com
   * also closes nights sold on Airbnb). `exclude` leaves out the asking channel's own bookings, so they do not echo back.
   */
  async exportIcs(token: string, excludeFeedId?: string): Promise<string | null> {
    const t = String(token ?? '').replace(/\.ics$/i, '');
    if (t.length < 16) return null;
    const room = await this.prisma.hotelRoom.findFirst({ where: { icalToken: t } });
    if (!room) return null;
    const since = new Date(Date.now() - 30 * 24 * 3600_000);
    const bookings = await this.prisma.roomBooking.findMany({
      where: { roomId: room.id, businessId: room.businessId, status: { in: ACTIVE_BOOKING_STATUSES } },
      select: { id: true, checkInDate: true, checkOutDate: true, nightCount: true },
    });
    const stays = bookings
      .map((b) => ({ uid: `${b.id}@faida`, start: b.checkInDate, end: b.checkOutDate ?? new Date(b.checkInDate.getTime() + Math.max(1, b.nightCount) * 24 * 3600_000) }))
      .filter((s) => s.end >= since);
    const blocks = await this.prisma.roomCalendarBlock.findMany({
      where: { roomId: room.id, businessId: room.businessId, endDate: { gte: since }, ...(excludeFeedId ? { feedId: { not: excludeFeedId } } : {}) },
      select: { id: true, startDate: true, endDate: true },
    });
    for (const b of blocks) stays.push({ uid: `${b.id}@faida-channel`, start: b.startDate, end: b.endDate });
    return buildIcs(`Room ${room.number}`, stays);
  }
}

/** Inside a booking's transaction: a night a channel already sold cannot be sold again at the desk. */
export async function channelClash(tx: any, businessId: string, roomId: string, checkIn: Date, checkOut: Date) {
  if (!tx.roomCalendarBlock) return null; // a test double without calendars: nothing synced, nothing blocked
  return tx.roomCalendarBlock.findFirst({
    where: { businessId, roomId, startDate: { lt: checkOut }, endDate: { gt: checkIn } },
    include: { feed: { select: { name: true } } },
  });
}
