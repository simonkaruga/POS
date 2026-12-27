import { Body, Controller, Delete, Get, Param, Post, Query, Req, Res, NotFoundException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Feature } from '@pos/shared';
import type { AuthUser } from '../auth/auth.service';
import { Public } from '../auth/jwt-auth.guard';
import { RequiresFeature, SkipSubscriptionCheck } from '../auth/subscription.guard';
import { RoomCalendarService } from './room-calendar.service';

type Authed = Request & { user: AuthUser };

/** Room calendar sync with Airbnb, Booking.com and other channels (iCal). */
@Controller('hotel-calendar')
export class RoomCalendarController {
  constructor(private calendars: RoomCalendarService) {}

  /** The room's calendar, imported by the channels. Public: the secret in the address is the credential. */
  @Public()
  @SkipSubscriptionCheck()
  @Get(':token')
  async feed(@Param('token') token: string, @Query('exclude') exclude: string | undefined, @Res() res: Response) {
    const ics = await this.calendars.exportIcs(token, exclude);
    if (!ics) throw new NotFoundException('Calendar not found');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(ics);
  }

  @RequiresFeature(Feature.HOTEL)
  @Get()
  overview(@Req() req: Authed) {
    return this.calendars.overview(req.user.businessId);
  }

  @RequiresFeature(Feature.HOTEL)
  @Post('rooms/:roomId/feeds')
  addFeed(@Param('roomId') roomId: string, @Body() body: { name?: string; url: string }, @Req() req: Authed) {
    return this.calendars.addFeed(req.user.businessId, roomId, body);
  }

  @RequiresFeature(Feature.HOTEL)
  @Post('rooms/:roomId/sync')
  sync(@Param('roomId') roomId: string, @Req() req: Authed) {
    return this.calendars.syncRoom(req.user.businessId, roomId);
  }

  @RequiresFeature(Feature.HOTEL)
  @Post('rooms/:roomId/rotate')
  rotate(@Param('roomId') roomId: string, @Req() req: Authed) {
    return this.calendars.rotateToken(req.user.businessId, roomId);
  }

  @RequiresFeature(Feature.HOTEL)
  @Delete('feeds/:feedId')
  remove(@Param('feedId') feedId: string, @Req() req: Authed) {
    return this.calendars.removeFeed(req.user.businessId, feedId);
  }
}
