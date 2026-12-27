import { Controller, Get, Post, Patch, Delete, Body, Param, Req, Query, UseGuards, HttpException, HttpStatus } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { RolesGuard, RequirePermission } from '../auth/roles.guard';

@Controller('businesses/:businessId/customers')
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class CustomersController {
  constructor(private customersService: CustomersService) {}

  @Post()
  @RequirePermission('customers.create')
  async create(@Param('businessId') businessId: string, @Body() body: unknown) {
    return this.customersService.create(businessId, body as Parameters<CustomersService['create']>[1]);
  }

  @Get()
  @RequirePermission('customers.read')
  async findAll(@Param('businessId') businessId: string, @Query('search') search?: string) {
    return this.customersService.findAll(businessId, search);
  }

  @Get('segmentation')
  @RequirePermission('customers.read')
  async segmentation(@Param('businessId') businessId: string) {
    return this.customersService.getCustomerSegmentation(businessId);
  }

  @Get('duplicates')
  @RequirePermission('customers.read')
  async findDuplicates(@Param('businessId') businessId: string) {
    return this.customersService.findDuplicates(businessId);
  }

  @Post('merge')
  @RequirePermission('customers.create')
  async merge(@Param('businessId') businessId: string, @Body() body: { primaryId: string; secondaryId: string }) {
    try {
      return await this.customersService.mergeCustomers(body.primaryId, body.secondaryId, businessId);
    } catch (err) {
      throw new HttpException((err as Error).message, HttpStatus.BAD_REQUEST);
    }
  }

  @Post('import-csv')
  @RequirePermission('customers.create')
  async importCsv(
    @Param('businessId') businessId: string,
    @Body() body: { rows: Array<{ name: string; phone?: string; email?: string; creditLimit?: number; owes?: number | string }> },
  ) {
    return this.customersService.importFromCsv(businessId, body.rows);
  }

  @Get(':id')
  @RequirePermission('customers.read')
  async findOne(@Param('businessId') businessId: string, @Param('id') id: string) {
    return this.customersService.findOne(id, businessId);
  }

  @Patch(':id')
  @RequirePermission('customers.create')
  async update(
    @Param('businessId') businessId: string,
    @Param('id') id: string,
    @Body() body: { name?: string; phone?: string; email?: string; kraPin?: string; creditLimitCents?: number },
  ) {
    return this.customersService.update(id, businessId, body);
  }

  @Patch(':id/set-credit-limit')
  @RequirePermission('customers.create')
  async setCreditLimit(
    @Param('businessId') businessId: string,
    @Param('id') id: string,
    @Body('newLimitCents') newLimitCents: number,
  ) {
    return this.customersService.setCreditLimit(id, businessId, newLimitCents);
  }

  @Patch(':id/request-credit')
  @RequirePermission('customers.create')
  async requestCreditIncrease(@Param('id') id: string, @Body('requestedLimitCents') requestedLimitCents: number) {
    return this.customersService.requestCreditIncrease(id, requestedLimitCents);
  }

  @Patch(':id/approve-credit')
  @RequirePermission('customers.create')
  async approveCredit(@Param('id') id: string) {
    return this.customersService.approveCredit(id);
  }

  @Patch(':id/reject-credit')
  @RequirePermission('customers.create')
  async rejectCredit(@Param('id') id: string) {
    return this.customersService.rejectCredit(id);
  }

  @Post(':id/payment')
  @RequirePermission('customers.create')
  async recordPayment(
    @Param('businessId') businessId: string,
    @Param('id') id: string,
    @Body() body: { amountCents: number; notes?: string; method?: string },
    @Req() req: { user?: { id?: string; storeId?: string | null } },
  ) {
    return this.customersService.recordPayment(id, businessId, body.amountCents, body.notes, body.method ?? 'CASH', { id: req.user?.id, storeId: req.user?.storeId });
  }

  @Get(':id/payment-history')
  @RequirePermission('customers.read')
  async paymentHistory(
    @Param('businessId') businessId: string,
    @Param('id') id: string,
  ) {
    return this.customersService.getPaymentHistory(id, businessId);
  }
}
