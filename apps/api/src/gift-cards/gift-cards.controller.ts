import { Feature } from '@pos/shared';
import { RequiresFeature } from '../auth/subscription.guard';
import { Controller, Post, Get, Body, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.service';
import { GiftCardsService } from './gift-cards.service';

@RequiresFeature(Feature.GIFT_CARDS)
@Controller('gift-cards')
export class GiftCardsController {
  constructor(private giftCardsService: GiftCardsService) {}

  /** Sell a card: the money taken is recorded on the till that took it. */
  @Post()
  async createGiftCard(
    @Body() data: { storeId: string; initialValueCents: number; purchasedBy?: string; payment: { method: string; reference?: string } },
    @Req() req: Request & { user: AuthUser },
  ) {
    return this.giftCardsService.createGiftCard({
      businessId: req.user.businessId, storeId: data?.storeId, amountCents: data?.initialValueCents, payment: data?.payment, purchasedBy: data?.purchasedBy, actorId: req.user.id,
    });
  }

  @Get(':code')
  async getGiftCard(@Param('code') code: string) {
    return this.giftCardsService.getGiftCard(code);
  }

  @Post(':code/redeem')
  async redeemGiftCard(
    @Param('code') code: string,
    @Body() data: { amountCents: number; saleId: string }
  ) {
    return this.giftCardsService.redeemGiftCard(code, data.amountCents, data.saleId);
  }

  @Post(':code/top-up')
  async topUpGiftCard(
    @Param('code') code: string,
    @Body() data: { storeId: string; amountCents: number; payment: { method: string; reference?: string } },
    @Req() req: Request & { user: AuthUser },
  ) {
    return this.giftCardsService.topUpGiftCard(code, {
      businessId: req.user.businessId, storeId: data?.storeId, amountCents: data?.amountCents, payment: data?.payment, actorId: req.user.id,
    });
  }

  @Get()
  async getGiftCards(
    @Query('businessId') businessId: string,
    @Query('status') status?: string
  ) {
    return this.giftCardsService.getGiftCards(businessId, status);
  }
}
