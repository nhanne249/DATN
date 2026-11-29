import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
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
import { PermissionService } from '../permission/permission.service';
import type {
  RequestWithUser,
  UserPayload,
} from '../common/interfaces/request-with-user.interface';

/**
 * Each settings list is gated by the module that uses it (the same mapping as the dashboard's
 * settings menu): labels → rooms, booking sources → bookings, payment methods / bank accounts
 * → finance, print templates → invoices. Categories depend on their type: expense categories
 * belong to finance, guest / booking categories to rooms.
 */
const EXPENSE_CATEGORY = 'expense';
const categoryResource = (type?: string | null) =>
  type === EXPENSE_CATEGORY ? 'entity.finance' : 'entity.room';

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
  constructor(
    private readonly settingsService: SettingsService,
    private readonly permissionService: PermissionService,
  ) {}

  private can(user: UserPayload, resourceKey: string, actionCode: string) {
    return this.permissionService.hasPermission({
      userId: user.id,
      jwtRole: user.role,
      resourceKey,
      actionCode,
    });
  }

  /** The actor needs `action` on the resource of every category type involved. */
  private async assertCategoryAccess(
    user: UserPayload,
    types: Array<string | undefined>,
    action: string,
  ) {
    const resources = new Set(
      types.filter((t) => t !== undefined).map(categoryResource),
    );
    for (const resource of resources) {
      if (!(await this.can(user, resource, action))) {
        throw new ForbiddenException(
          `Bạn không có quyền thực hiện hành động này (${resource}:${action})`,
        );
      }
    }
  }

  /** Without `type`: every category the actor may see (room and/or expense categories). */
  @Get('categories')
  async getCategories(
    @Req() req: RequestWithUser,
    @Query('propertyId') propertyId: string,
    @Query('type') type?: string,
  ) {
    if (type) {
      await this.assertCategoryAccess(req.user, [type], 'view');
      return this.settingsService.getCategories(propertyId, type);
    }
    const [rooms, finance] = await Promise.all([
      this.can(req.user, categoryResource(undefined), 'view'),
      this.can(req.user, categoryResource(EXPENSE_CATEGORY), 'view'),
    ]);
    if (rooms && finance) return this.settingsService.getCategories(propertyId);
    if (rooms)
      return this.settingsService.getCategories(propertyId, undefined, {
        excludeType: EXPENSE_CATEGORY,
      });
    if (finance)
      return this.settingsService.getCategories(propertyId, EXPENSE_CATEGORY);
    throw new ForbiddenException(
      'Bạn không có quyền thực hiện hành động này (entity.room:view)',
    );
  }

  @Post('categories')
  async createCategory(
    @Req() req: RequestWithUser,
    @Body() dto: CreateCategoryDto,
  ) {
    await this.assertCategoryAccess(req.user, [dto.type || 'guest'], 'create');
    return this.settingsService.createCategory(dto);
  }

  @Patch('categories/:id')
  async updateCategory(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    const propertyId = queryPropertyId || bodyPropertyId;
    const currentType = await this.settingsService.getCategoryType(
      id,
      propertyId,
    );
    // Moving a category to another type needs the rights of both
    await this.assertCategoryAccess(
      req.user,
      [currentType, dto.type],
      'update',
    );
    return this.settingsService.updateCategory(id, dto, propertyId);
  }

  @Delete('categories/:id')
  async removeCategory(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    const currentType = await this.settingsService.getCategoryType(
      id,
      propertyId,
    );
    await this.assertCategoryAccess(req.user, [currentType], 'delete');
    return this.settingsService.removeCategory(id, propertyId);
  }

  @Get('print-templates')
  @RequirePermission('entity.invoice', 'view')
  getPrintTemplates(
    @Query('propertyId') propertyId: string,
    @Query('type') type?: string,
  ) {
    return this.settingsService.getPrintTemplates(propertyId, type);
  }

  @Get('print-templates/type/:type')
  @RequirePermission('entity.invoice', 'view')
  getPrintTemplateByType(
    @Param('type') type: string,
    @Query('propertyId') propertyId: string,
  ) {
    return this.settingsService.getPrintTemplateByType(propertyId, type);
  }

  @Post('print-templates')
  // Templates carry the bank / transfer details printed on receipts: settings admins only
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
    return this.settingsService.updatePrintTemplate(
      id,
      dto,
      queryPropertyId || bodyPropertyId,
    );
  }

  @Delete('print-templates/:id')
  @RequirePermission('entity.invoice', 'delete')
  removePrintTemplate(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removePrintTemplate(id, propertyId);
  }

  // ===== PAYMENT METHODS =====
  @Get('payment-methods')
  @RequirePermission('entity.finance', 'view')
  getPaymentMethods(@Query('propertyId') propertyId: string) {
    return this.settingsService.getPaymentMethods(propertyId);
  }

  @Post('payment-methods')
  @RequirePermission('entity.finance', 'create')
  createPaymentMethod(@Body() dto: CreatePaymentMethodDto) {
    return this.settingsService.createPaymentMethod(dto);
  }

  @Patch('payment-methods/:id')
  @RequirePermission('entity.finance', 'update')
  updatePaymentMethod(
    @Param('id') id: string,
    @Body() dto: UpdatePaymentMethodDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updatePaymentMethod(
      id,
      dto,
      queryPropertyId || bodyPropertyId,
    );
  }

  @Delete('payment-methods/:id')
  @RequirePermission('entity.finance', 'delete')
  removePaymentMethod(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removePaymentMethod(id, propertyId);
  }

  // ===== BANK ACCOUNTS =====
  @Get('bank-accounts')
  @RequirePermission('entity.finance', 'view')
  getBankAccounts(@Query('propertyId') propertyId: string) {
    return this.settingsService.getBankAccounts(propertyId);
  }

  @Post('bank-accounts')
  @RequirePermission('entity.finance', 'create')
  createBankAccount(@Body() dto: CreateBankAccountDto) {
    return this.settingsService.createBankAccount(dto);
  }

  @Patch('bank-accounts/:id')
  @RequirePermission('entity.finance', 'update')
  updateBankAccount(
    @Param('id') id: string,
    @Body() dto: UpdateBankAccountDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updateBankAccount(
      id,
      dto,
      queryPropertyId || bodyPropertyId,
    );
  }

  @Delete('bank-accounts/:id')
  @RequirePermission('entity.finance', 'delete')
  removeBankAccount(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removeBankAccount(id, propertyId);
  }

  // ===== BOOKING SOURCES =====
  @Get('sources')
  @RequirePermission('entity.booking', 'view')
  getBookingSources(@Query('propertyId') propertyId: string) {
    return this.settingsService.getBookingSources(propertyId);
  }

  @Post('sources')
  // Front desk reads the sources; editing the list is a manager decision
  @RequirePermission('entity.booking', 'manage')
  createBookingSource(@Body() dto: CreateBookingSourceDto) {
    return this.settingsService.createBookingSource(dto);
  }

  @Patch('sources/:id')
  @RequirePermission('entity.booking', 'manage')
  updateBookingSource(
    @Param('id') id: string,
    @Body() dto: UpdateBookingSourceDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updateBookingSource(
      id,
      dto,
      queryPropertyId || bodyPropertyId,
    );
  }

  @Delete('sources/:id')
  @RequirePermission('entity.booking', 'delete')
  removeBookingSource(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removeBookingSource(id, propertyId);
  }

  // ===== LABELS =====
  @Get('labels')
  @RequirePermission('entity.room', 'view')
  getLabels(@Query('propertyId') propertyId: string) {
    return this.settingsService.getLabels(propertyId);
  }

  @Post('labels')
  @RequirePermission('entity.room', 'create')
  createLabel(@Body() dto: CreateLabelDto) {
    return this.settingsService.createLabel(dto);
  }

  @Patch('labels/:id')
  @RequirePermission('entity.room', 'update')
  updateLabel(
    @Param('id') id: string,
    @Body() dto: UpdateLabelDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.settingsService.updateLabel(
      id,
      dto,
      queryPropertyId || bodyPropertyId,
    );
  }

  @Delete('labels/:id')
  @RequirePermission('entity.room', 'delete')
  removeLabel(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.settingsService.removeLabel(id, propertyId);
  }
}
