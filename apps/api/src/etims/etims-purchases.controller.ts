import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.service';
import { EtimsPurchasesService } from './oscu/etims-purchases.service';

type AuthedRequest = Request & { user: AuthUser };
const actorOf = (req: AuthedRequest) => ({ id: req.user.id, name: req.user.name ?? 'Faida user' });

/** Supplier eTIMS invoices: what suppliers filed against this business's KRA PIN. */
@Controller('etims/purchases')
export class EtimsPurchasesController {
  constructor(private purchases: EtimsPurchasesService) {}

  @Get()
  list(@Req() req: AuthedRequest, @Query('status') status?: string) {
    return this.purchases.list(req.user.businessId, status);
  }

  @Get('summary')
  summary(@Req() req: AuthedRequest, @Query('year') year?: string) {
    const y = Number(year);
    return this.purchases.summary(req.user.businessId, Number.isInteger(y) && y > 2000 && y < 2100 ? y : undefined);
  }

  @Post('sync')
  sync(@Req() req: AuthedRequest) {
    return this.purchases.sync(req.user.businessId);
  }

  @Post(':id/confirm')
  confirm(@Param('id') id: string, @Body() body: { purchaseOrderId?: string | null; note?: string | null } | undefined, @Req() req: AuthedRequest) {
    return this.purchases.confirm(req.user.businessId, id, actorOf(req), { purchaseOrderId: body?.purchaseOrderId, note: body?.note });
  }

  @Post(':id/reject')
  reject(@Param('id') id: string, @Body('reason') reason: string, @Req() req: AuthedRequest) {
    return this.purchases.reject(req.user.businessId, id, actorOf(req), reason);
  }

  @Post(':id/reopen')
  reopen(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.purchases.reopen(req.user.businessId, id);
  }

  @Patch(':id/link')
  link(@Param('id') id: string, @Body('purchaseOrderId') purchaseOrderId: string | null, @Req() req: AuthedRequest) {
    return this.purchases.link(req.user.businessId, id, purchaseOrderId ?? null);
  }
}
