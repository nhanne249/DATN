import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ReportsService } from './reports.service';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { STAFF_ROLES } from '../auth/constants/role-groups.constant';
import { Response } from 'express';

@ApiTags('Reports')
@Controller('reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@Roles(...STAFF_ROLES)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) { }

  @Get('summary')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get report summary across revenue, payments and operations' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: true })
  @ApiQuery({ name: 'endDate', required: true })
  getSummary(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reportsService.getReportSummary(
      propertyId,
      new Date(startDate),
      new Date(endDate),
    );
  }

  @Get('export/revenue')
  @RequirePermission('entity.report', 'export')
  @ApiOperation({ summary: 'Export revenue report as CSV' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: true })
  @ApiQuery({ name: 'endDate', required: true })
  async exportRevenue(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() res: Response,
  ) {
    const exportData = await this.reportsService.exportRevenueReport(
      propertyId,
      new Date(startDate),
      new Date(endDate),
    );

    const csv = ['date,type,amount,detail', ...exportData.rows.map((row) => `${row.date},${row.type},${row.amount},${row.detail}`)].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exportData.filename}"`);
    res.send(csv);
  }

  @Get('monthly')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get monthly financial report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'year', required: true })
  getMonthly(
    @Query('propertyId') propertyId: string,
    @Query('year') year: string,
  ) {
    return this.reportsService.getMonthlyReport(propertyId, parseInt(year));
  }

  @Get('revenue')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get revenue report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: true })
  @ApiQuery({ name: 'endDate', required: true })
  getRevenue(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reportsService.getRevenueReport(
      propertyId,
      new Date(startDate),
      new Date(endDate),
    );
  }

  @Get('services')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get services report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: true })
  @ApiQuery({ name: 'endDate', required: true })
  getServices(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reportsService.getServicesReport(
      propertyId,
      new Date(startDate),
      new Date(endDate),
    );
  }

  @Get('operations')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get operations report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: true })
  @ApiQuery({ name: 'endDate', required: true })
  getOperations(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reportsService.getOperationsReport(
      propertyId,
      new Date(startDate),
      new Date(endDate),
    );
  }

  @Get('payments')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get payments report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: true })
  @ApiQuery({ name: 'endDate', required: true })
  getPayments(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reportsService.getPaymentsReport(
      propertyId,
      new Date(startDate),
      new Date(endDate),
    );
  }

  @Get('performance')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get performance report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: true })
  @ApiQuery({ name: 'endDate', required: true })
  getPerformance(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.reportsService.getPerformanceReport(
      propertyId,
      new Date(startDate),
      new Date(endDate),
    );
  }
}
