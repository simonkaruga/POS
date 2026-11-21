import { Feature } from '@pos/shared';
import { RequiresFeature } from '../auth/subscription.guard';
import { Controller, Get, Post, Body, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.service';
import { LayawayService } from './layaway.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { RolesGuard, RequirePermission } from '../auth/roles.guard';

type Authed = Request & { user: AuthUser };
const actorOf = (req: Authed) => ({ id: req.user.id, name: req.user.name });

@RequiresFeature(Feature.LAYAWAY)
@Controller('businesses/:businessId/layaway')
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class LayawayController {
  constructor(private layawayService: LayawayService) {}

  /** Open a layaway: the customer, what they are laying away, and the deposit they pay today. */
  @Post()
  @RequirePermission('pos.create')
  async create(@Param('businessId') businessId: string, @Body() body: unknown, @Req() req: Authed) {
    return this.layawayService.create(businessId, actorOf(req), body as Parameters<LayawayService['create']>[2]);
  }

  /** A payment towards it. The last one completes the layaway into a sale (receipt, eTIMS, stock out). */
  @Post(':id/payment')
  @RequirePermission('pos.create')
  async addPayment(
    @Param('businessId') businessId: string,
    @Param('id') id: string,
    @Body() body: { amountCents: number; method: string; reference?: string },
    @Req() req: Authed,
  ) {
    return this.layawayService.addPayment(id, businessId, actorOf(req), body ?? {});
  }

  /** Call it off and pay the deposits back, less any fee kept. */
  @Post(':id/cancel')
  @RequirePermission('voids.create')
  async cancel(
    @Param('businessId') businessId: string,
    @Param('id') id: string,
    @Body() body: { keepCents?: number; refundMethod?: string; reason?: string },
    @Req() req: Authed,
  ) {
    return this.layawayService.cancel(id, businessId, actorOf(req), body ?? {});
  }

  @Get()
  @RequirePermission('pos.read')
  async findAll(@Param('businessId') businessId: string, @Query('customerId') customerId?: string, @Query('status') status?: string) {
    return this.layawayService.findAll(businessId, customerId, status);
  }

  @Get(':id')
  @RequirePermission('pos.read')
  async findOne(@Param('businessId') businessId: string, @Param('id') id: string) {
    return this.layawayService.findOne(id, businessId);
  }
}
