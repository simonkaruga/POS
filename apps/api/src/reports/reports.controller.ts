import { Feature } from '@pos/shared';
import { RequiresFeature, SkipSubscriptionCheck } from '../auth/subscription.guard';
import { Controller, Get, Post, Query, Body, UseGuards, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { ReportsService } from './reports.service';
import { PdfService } from './pdf.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';

@UseGuards(JwtAuthGuard, TenantGuard)
@RequiresFeature(Feature.REPORTS_BASIC)
@Controller('reports')
export class ReportsController {
  constructor(private reports: ReportsService, private pdf: PdfService) {}

  @Get('sales')
  async salesReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.salesReport(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @Get('payment-methods')
  async paymentMethodBreakdown(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.paymentMethodBreakdown(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @Get('vat')
  async vatReport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.reports.vatReport(businessId, new Date(startDate), new Date(endDate), storeId);
  }

  @Get('tot')
  async totReport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.reports.totReport(businessId, new Date(startDate), new Date(endDate), storeId);
  }

  @Get('vat-return-itax')
  async vatReturnItax(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.reports.vatReturn(businessId, new Date(startDate), new Date(endDate), storeId);
  }

  @Get('stock-valuation')
  async stockValuation(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.reports.stockValuation(businessId, storeId);
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('profit-loss')
  async profitAndLoss(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.reports.profitAndLoss(businessId, new Date(startDate), new Date(endDate), storeId);
  }

  @Get('x-report')
  async xReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId: string,
    @Query('cashierId') cashierId: string,
  ) {
    return this.reports.xReport(businessId, storeId, cashierId);
  }

  @Post('z-report')
  async zReport(
    @Body() dto: { businessId: string; storeId: string; cashierId: string; closingBalanceCents: number },
  ) {
    return this.reports.zReport(dto.businessId, dto.storeId, dto.cashierId, dto.closingBalanceCents);
  }

  @Get('expenses')
  async expenseReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('category') category?: string,
  ) {
    return this.reports.expenseReport(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
      category,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('commissions')
  async commissionReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('employeeId') employeeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.commissionReport(
      businessId,
      storeId,
      employeeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('attendance')
  async attendanceReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('employeeId') employeeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.attendanceReport(
      businessId,
      storeId,
      employeeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.RECIPES)
  @Get('recipe-variance')
  async recipeVarianceReport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.recipeVarianceReport(businessId, new Date(startDate), new Date(endDate));
  }

  @RequiresFeature(Feature.BUNDLES)
  @Get('bundle-profitability')
  async bundleProfitabilityReport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.bundleProfitabilityReport(businessId, new Date(startDate), new Date(endDate));
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('supplier-ledger')
  async supplierLedgerReport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('supplierId') supplierId?: string,
  ) {
    return this.reports.supplierLedgerReport(
      businessId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
      supplierId,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('supplier-performance')
  async supplierPerformanceReport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.supplierPerformanceReport(businessId, new Date(startDate), new Date(endDate));
  }

  @RequiresFeature(Feature.REPORTS_CUSTOM)
  @Get('cross-store-dashboard')
  async crossStoreDashboard(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.crossStoreDashboard(
      businessId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('credit-book')
  async creditBook(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.creditBook(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('historical-stock')
  async historicalStockReport(
    @Query('businessId') businessId: string,
    @Query('asOfDate') asOfDate: string,
    @Query('storeId') storeId?: string,
  ) {
    // Always use end-of-day so the full selected date is included
    const endOfDay = new Date(asOfDate);
    endOfDay.setUTCHours(23, 59, 59, 999);
    return this.reports.historicalStockReport(
      businessId,
      endOfDay,
      storeId,
    );
  }

  @RequiresFeature(Feature.LAYAWAY)
  @Get('layaway-book')
  async layawayBook(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('status') status?: string,
  ) {
    return this.reports.layawayBook(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
      status,
    );
  }

  @Get('proforma-pipeline')
  async proformaPipeline(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.reports.proformaPipeline(businessId, storeId);
  }

  @RequiresFeature(Feature.SERIAL_TRACKING)
  @Get('serial-registry')
  async serialRegistry(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('status') status?: string,
    @Query('itemId') itemId?: string,
  ) {
    return this.reports.serialRegistry(businessId, storeId, status, itemId);
  }

  @RequiresFeature(Feature.REPORTS_CUSTOM)
  @Get('kra-export')
  async kraFormattedExport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reports.kraFormattedExport(businessId, new Date(startDate), new Date(endDate));
  }

  @RequiresFeature(Feature.AUDIT_LOGS)
  @Get('audit-log-export')
  async auditLogExport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.auditLogExport(
      businessId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('grn-discrepancy')
  async grnDiscrepancyReport(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('supplierId') supplierId?: string,
  ) {
    return this.reports.grnDiscrepancyReport(
      businessId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
      supplierId,
    );
  }

  // The owner's data is theirs on every plan, and still downloadable after a plan lapses or is cancelled.
  @SkipSubscriptionCheck()
  @Get('full-data-export')
  async fullDataExport(@Query('businessId') businessId: string) {
    return this.reports.fullDataExport(businessId);
  }

  @RequiresFeature(Feature.RECIPES)
  @Get('recipe-costing')
  async recipeCostingReport(@Query('businessId') businessId: string) {
    return this.reports.recipeCostingReport(businessId);
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('supplier-ageing')
  async supplierAgeingReport(
    @Query('businessId') businessId: string,
    @Query('asOfDate') asOfDate?: string,
  ) {
    return this.reports.supplierAgeingReport(
      businessId,
      asOfDate ? new Date(asOfDate) : undefined,
    );
  }

  @Get('item-summary')
  async itemSummaryReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.itemSummaryReport(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('expiry')
  getExpiryReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId: string,
    @Query('days') days: string,
  ) {
    return this.reports.getExpiryReport(businessId, storeId || undefined, parseInt(days) || 30);
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('employee-sales')
  async employeeSalesReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('employeeId') employeeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.employeeSalesReport(
      businessId,
      storeId,
      employeeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  // ─── PDF Endpoints ────────────────────────────────────────────

  @Get('pdf/sale/:saleId')
  async salePdf(@Param('saleId') saleId: string, @Res() res: Response) {
    const html = await this.pdf.generateSaleReceipt(saleId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('pdf/vat')
  async vatPdf(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() res: Response,
  ) {
    const html = await this.pdf.generateVATReport(businessId, startDate, endDate);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('pdf/po/:poId')
  async poPdf(@Param('poId') poId: string, @Res() res: Response) {
    const html = await this.pdf.generatePurchaseOrder(poId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('pdf/customer-statement/:customerId')
  async customerStatementPdf(
    @Param('customerId') customerId: string,
    @Query('startDate') s: string,
    @Query('endDate') e: string,
    @Res() res: Response,
  ) {
    const html = await this.pdf.generateCustomerStatement(
      customerId,
      new Date(s),
      new Date(e),
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @RequiresFeature(Feature.PAYROLL)
  @Get('pdf/payslip/:employeeId')
  async payslipPdf(
    @Param('employeeId') employeeId: string,
    @Query('month') month: string,
    @Query('year') year: string,
    @Res() res: Response,
  ) {
    const html = await this.pdf.generatePayslip(employeeId, Number(month), Number(year));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @RequiresFeature(Feature.PAYROLL)
  @Get('pdf/p9/:employeeId')
  async p9Pdf(
    @Param('employeeId') employeeId: string,
    @Query('year') year: string,
    @Res() res: Response,
  ) {
    const html = await this.pdf.generateP9(employeeId, Number(year));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @RequiresFeature(Feature.PAYROLL)
  @Get('pdf/p10')
  async p10Pdf(
    @Query('businessId') businessId: string,
    @Query('month') month: string,
    @Query('year') year: string,
    @Res() res: Response,
  ) {
    const html = await this.pdf.generateP10(businessId, Number(month), Number(year));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @RequiresFeature(Feature.FIELD_SALES)
  @Get('pdf/field-order-invoice/:orderId')
  async fieldOrderInvoicePdf(@Param('orderId') orderId: string, @Res() res: Response) {
    const html = await this.pdf.generateFieldOrderInvoice(orderId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @RequiresFeature(Feature.FIELD_SALES)
  @Get('pdf/field-order-delivery-note/:orderId')
  async fieldOrderDeliveryNotePdf(@Param('orderId') orderId: string, @Res() res: Response) {
    const html = await this.pdf.generateFieldOrderDeliveryNote(orderId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('pdf/delivery-receipt/:deliveryId')
  async deliveryReceiptPdf(@Param('deliveryId') deliveryId: string, @Res() res: Response) {
    const html = await this.pdf.generateDeliveryReceipt(deliveryId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('pdf/debit-note/:returnId')
  async debitNotePdf(@Param('returnId') returnId: string, @Res() res: Response) {
    const html = await this.pdf.generateDebitNote(returnId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @RequiresFeature(Feature.EXPENSES)
  @Get('pdf/expense-report')
  async expenseReportPdf(
    @Query('employeeId') employeeId: string,
    @Query('month') month: string,
    @Res() res: Response,
  ) {
    const html = await this.pdf.generateExpenseReport(employeeId, month);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('vat-return')
  async vatReturn(
    @Query('businessId') businessId: string,
    @Query('month') month: string,
  ) {
    return this.reports.getVATReturn(businessId, month);
  }

  @RequiresFeature(Feature.PAYROLL)
  @Get('nssf-return')
  async nssfReturn(
    @Query('businessId') businessId: string,
    @Query('month') month: string,
    @Query('year') year: string,
    @Res() res: Response,
  ) {
    const csv = await this.reports.nssfReturnFile(businessId, Number(month), Number(year));
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="NSSF-Return-${month}-${year}.csv"`);
    res.send(csv);
  }

  @RequiresFeature(Feature.PAYROLL)
  @Get('shif-return')
  async shifReturn(
    @Query('businessId') businessId: string,
    @Query('month') month: string,
    @Query('year') year: string,
    @Res() res: Response,
  ) {
    const csv = await this.reports.shifReturnFile(businessId, Number(month), Number(year));
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="SHIF-Return-${month}-${year}.csv"`);
    res.send(csv);
  }
  /** Legacy path — NHIF became SHIF on 1 Oct 2024. Kept so old links keep working. */
  @RequiresFeature(Feature.PAYROLL)
  @Get('nhif-return')
  async nhifReturnLegacy(
    @Query('businessId') businessId: string,
    @Query('month') month: string,
    @Query('year') year: string,
    @Res() res: Response,
  ) {
    const csv = await this.reports.shifReturnFile(businessId, Number(month), Number(year));
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="SHIF-Return-${month}-${year}.csv"`);
    res.send(csv);
  }

  @RequiresFeature(Feature.TRANSFERS)
  @Get('stock-transfers')
  async stockTransfers(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.stockTransfers(
      businessId,
      storeId,
      status,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('dead-stock')
  async deadStockReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('days') days?: string,
  ) {
    return this.reports.deadStockReport(businessId, storeId, days ? Number(days) : 90);
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('gross-margin')
  async grossMarginReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.grossMarginByCategory(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('shrinkage')
  async shrinkageReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.shrinkageReport(
      businessId, storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_CUSTOM)
  @Get('department-pnl')
  async departmentPnl(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.departmentPnl(
      businessId, storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('customer-analytics')
  async customerAnalytics(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.customerAnalytics(
      businessId,
      storeId,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @RequiresFeature(Feature.FORECASTING)
  @Get('forecast')
  async forecastReport(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('days') days?: string,
  ) {
    return this.reports.advancedForecast(
      businessId,
      storeId,
      days ? parseInt(days) : 30,
    );
  }

  @RequiresFeature(Feature.REPORTS_CUSTOM)
  @Get('menu-engineering')
  async menuEngineering(
    @Query('businessId') businessId: string,
    @Query('storeId') storeId?: string,
    @Query('days') days = '30',
  ) {
    return this.reports.menuEngineering(businessId, storeId, parseInt(days));
  }

  @RequiresFeature(Feature.REPORTS_CUSTOM)
  @Get('basket-analysis')
  async basketAnalysis(
    @Query('businessId') businessId: string,
    @Query('days') days = '30',
  ) {
    return this.reports.basketAnalysis(businessId, parseInt(days));
  }

  @RequiresFeature(Feature.REPORTS_CUSTOM)
  @Get('clv')
  async clv(@Query('businessId') businessId: string) {
    return this.reports.customerLifetimeValue(businessId);
  }

  @RequiresFeature(Feature.REPORTS_ADVANCED)
  @Get('nps-summary')
  async npsSummary(
    @Query('businessId') businessId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.reports.npsSummary(businessId, startDate, endDate);
  }

  @Get('field-invoice-ageing')
  async fieldInvoiceAgeing(@Query('businessId') businessId: string) {
    return this.reports.fieldInvoiceAgeing(businessId);
  }
}
