import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SettingsService } from './settings.service';
import {
  CreateBankAccountDto,
  CreateBookingSourceDto,
  CreateCategoryDto,
  CreateLabelDto,
  CreatePaymentMethodDto,
  CreatePrintTemplateDto,
  UpdateBankAccountDto,
  UpdateBookingSourceDto,
  UpdateCategoryDto,
  UpdateLabelDto,
  UpdatePaymentMethodDto,
  UpdatePrintTemplateDto,
} from './dto/settings.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { MANAGEMENT_ROLES } from '../auth/constants/role-groups.constant';

/*
 * Update/delete routes scope the record by the propertyId the PropertyAccessGuard
 * validated (query first, then body — the same order the guard checks).
 */
@ApiTags('Settings')
@Controller('settings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@Roles(...MANAGEMENT_ROLES)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) { }

  @Get('categories')
  @RequirePermission('entity.permission', 'view')
  getCategories(
    @Query('propertyId') propertyId: string,
    @Query('type') type?: string,
  ) {
    return this.settingsService.getCategories(propertyId, type);
  }

  @Post('categories')
  @RequirePermission('entity.permission', 'create')
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.settingsService.createCategory(dto);
  }

  @Patch('categories/:id')
  @RequirePermission('entity.permission', 'update')
  updateCategory(
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updateCategory(id, dto, queryPropertyId || bodyPropertyId);
  }

  @Delete('categories/:id')
  @RequirePermission('entity.permission', 'delete')
  removeCategory(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removeCategory(id, propertyId);
  }

  @Get('print-templates')
  @RequirePermission('entity.permission', 'view')
  getPrintTemplates(
    @Query('propertyId') propertyId: string,
    @Query('type') type?: string,
  ) {
    return this.settingsService.getPrintTemplates(propertyId, type);
  }

  @Get('print-templates/type/:type')
  @RequirePermission('entity.permission', 'view')
  getPrintTemplateByType(
    @Param('type') type: string,
    @Query('propertyId') propertyId: string,
  ) {
    return this.settingsService.getPrintTemplateByType(propertyId, type);
  }

  @Post('print-templates')
  @RequirePermission('entity.permission', 'create')
  upsertPrintTemplate(@Body() dto: CreatePrintTemplateDto) {
    return this.settingsService.upsertPrintTemplate(dto);
  }

  @Patch('print-templates/:id')
  @RequirePermission('entity.permission', 'update')
  updatePrintTemplate(
    @Param('id') id: string,
    @Body() dto: UpdatePrintTemplateDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updatePrintTemplate(id, dto, queryPropertyId || bodyPropertyId);
  }

  @Delete('print-templates/:id')
  @RequirePermission('entity.permission', 'delete')
  removePrintTemplate(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removePrintTemplate(id, propertyId);
  }

  // ===== PAYMENT METHODS =====
  @Get('payment-methods')
  @RequirePermission('entity.permission', 'view')
  getPaymentMethods(@Query('propertyId') propertyId: string) {
    return this.settingsService.getPaymentMethods(propertyId);
  }

  @Post('payment-methods')
  @RequirePermission('entity.permission', 'create')
  createPaymentMethod(@Body() dto: CreatePaymentMethodDto) {
    return this.settingsService.createPaymentMethod(dto);
  }

  @Patch('payment-methods/:id')
  @RequirePermission('entity.permission', 'update')
  updatePaymentMethod(
    @Param('id') id: string,
    @Body() dto: UpdatePaymentMethodDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updatePaymentMethod(id, dto, queryPropertyId || bodyPropertyId);
  }

  @Delete('payment-methods/:id')
  @RequirePermission('entity.permission', 'delete')
  removePaymentMethod(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removePaymentMethod(id, propertyId);
  }

  // ===== BANK ACCOUNTS =====
  @Get('bank-accounts')
  @RequirePermission('entity.permission', 'view')
  getBankAccounts(@Query('propertyId') propertyId: string) {
    return this.settingsService.getBankAccounts(propertyId);
  }

  @Post('bank-accounts')
  @RequirePermission('entity.permission', 'create')
  createBankAccount(@Body() dto: CreateBankAccountDto) {
    return this.settingsService.createBankAccount(dto);
  }

  @Patch('bank-accounts/:id')
  @RequirePermission('entity.permission', 'update')
  updateBankAccount(
    @Param('id') id: string,
    @Body() dto: UpdateBankAccountDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updateBankAccount(id, dto, queryPropertyId || bodyPropertyId);
  }

  @Delete('bank-accounts/:id')
  @RequirePermission('entity.permission', 'delete')
  removeBankAccount(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removeBankAccount(id, propertyId);
  }

  // ===== BOOKING SOURCES =====
  @Get('sources')
  @RequirePermission('entity.permission', 'view')
  getBookingSources(@Query('propertyId') propertyId: string) {
    return this.settingsService.getBookingSources(propertyId);
  }

  @Post('sources')
  @RequirePermission('entity.permission', 'create')
  createBookingSource(@Body() dto: CreateBookingSourceDto) {
    return this.settingsService.createBookingSource(dto);
  }

  @Patch('sources/:id')
  @RequirePermission('entity.permission', 'update')
  updateBookingSource(
    @Param('id') id: string,
    @Body() dto: UpdateBookingSourceDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updateBookingSource(id, dto, queryPropertyId || bodyPropertyId);
  }

  @Delete('sources/:id')
  @RequirePermission('entity.permission', 'delete')
  removeBookingSource(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removeBookingSource(id, propertyId);
  }

  // ===== LABELS =====
  @Get('labels')
  @RequirePermission('entity.permission', 'view')
  getLabels(@Query('propertyId') propertyId: string) {
    return this.settingsService.getLabels(propertyId);
  }

  @Post('labels')
  @RequirePermission('entity.permission', 'create')
  createLabel(@Body() dto: CreateLabelDto) {
    return this.settingsService.createLabel(dto);
  }

  @Patch('labels/:id')
  @RequirePermission('entity.permission', 'update')
  updateLabel(
    @Param('id') id: string,
    @Body() dto: UpdateLabelDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updateLabel(id, dto, queryPropertyId || bodyPropertyId);
  }

  @Delete('labels/:id')
  @RequirePermission('entity.permission', 'delete')
  removeLabel(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removeLabel(id, propertyId);
  }
}
