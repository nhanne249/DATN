import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ReportsService } from './reports.service';
import {
  endOfVnDay,
  parseRangeEnd,
  parseRangeStart,
  startOfVnDay,
  vnToday,
} from '../common/utils/date.util';
import { shiftDayKey } from './stay-stats.util';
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

const MAX_RANGE_DAYS = 732;

/** Preset ranges, mirroring the report pages' period selector (Vietnam days). */
function periodRange(period?: string): [Date, Date] {
  const today = vnToday();
  const [year, month] = today.split('-');
  switch (period) {
    case 'today':
      return [startOfVnDay(today), endOfVnDay(today)];
    case '30days':
      return [startOfVnDay(shiftDayKey(today, -30)), endOfVnDay(today)];
    case 'thisMonth': {
      const nextMonth = new Date(Date.UTC(+year, +month, 1)).toISOString().slice(0, 10);
      return [startOfVnDay(`${year}-${month}-01`), endOfVnDay(shiftDayKey(nextMonth, -1))];
    }
    case 'lastMonth': {
      const first = new Date(Date.UTC(+year, +month - 2, 1)).toISOString().slice(0, 10);
      return [startOfVnDay(first), endOfVnDay(shiftDayKey(`${year}-${month}-01`, -1))];
    }
    case 'thisYear':
      return [startOfVnDay(`${year}-01-01`), endOfVnDay(`${year}-12-31`)];
    case 'next7days':
      return [startOfVnDay(today), endOfVnDay(shiftDayKey(today, 7))];
    default:
      return [startOfVnDay(shiftDayKey(today, -7)), endOfVnDay(today)];
  }
}

/**
 * startDate/endDate: 'yyyy-MM-dd' = whole Vietnam day (end inclusive), ISO = as-is.
 * Both omitted → the `period` preset (default: last 7 days).
 */
function resolveReportRange(
  startDate?: string,
  endDate?: string,
  period?: string,
): [Date, Date] {
  if (!startDate && !endDate) return periodRange(period);
  const start = parseRangeStart(startDate);
  const end = parseRangeEnd(endDate);
  if (!start || !end) {
    throw new BadRequestException('startDate and endDate must be valid dates (yyyy-MM-dd)');
  }
  if (start > end) {
    throw new BadRequestException('startDate must not be after endDate');
  }
  if (end.getTime() - start.getTime() > MAX_RANGE_DAYS * 24 * 60 * 60 * 1000) {
    throw new BadRequestException(`Date range must not exceed ${MAX_RANGE_DAYS} days`);
  }
  return [start, end];
}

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
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'period', required: false })
  getSummary(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('period') period?: string,
  ) {
    return this.reportsService.getReportSummary(
      propertyId,
      ...resolveReportRange(startDate, endDate, period),
    );
  }

  @Get('export/revenue')
  @RequirePermission('entity.report', 'export')
  @ApiOperation({ summary: 'Export revenue report as CSV' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'period', required: false })
  async exportRevenue(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() res: Response,
    @Query('period') period?: string,
  ) {
    const exportData = await this.reportsService.exportRevenueReport(
      propertyId,
      ...resolveReportRange(startDate, endDate, period),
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
    return this.reportsService.getMonthlyReport(propertyId, Number(year));
  }

  @Get('revenue')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get revenue report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'period', required: false })
  getRevenue(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('period') period?: string,
  ) {
    return this.reportsService.getRevenueReport(
      propertyId,
      ...resolveReportRange(startDate, endDate, period),
    );
  }

  @Get('services')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get services report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'period', required: false })
  getServices(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('period') period?: string,
  ) {
    return this.reportsService.getServicesReport(
      propertyId,
      ...resolveReportRange(startDate, endDate, period),
    );
  }

  @Get('operations')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get operations report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'period', required: false })
  getOperations(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('period') period?: string,
  ) {
    return this.reportsService.getOperationsReport(
      propertyId,
      ...resolveReportRange(startDate, endDate, period),
    );
  }

  @Get('payments')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get payments report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'period', required: false })
  getPayments(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('period') period?: string,
  ) {
    return this.reportsService.getPaymentsReport(
      propertyId,
      ...resolveReportRange(startDate, endDate, period),
    );
  }

  @Get('performance')
  @RequirePermission('entity.report', 'view')
  @ApiOperation({ summary: 'Get performance report' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'period', required: false })
  getPerformance(
    @Query('propertyId') propertyId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('period') period?: string,
  ) {
    return this.reportsService.getPerformanceReport(
      propertyId,
      ...resolveReportRange(startDate, endDate, period),
    );
  }
}
