import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { STAFF_ROLES } from '../auth/constants/role-groups.constant';
import { PortalService } from './portal.service';
import { UserService } from '../user/user.service';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';
import {
  ApplyDynamicPricingDto,
  AssignChannelMessageDto,
  BulkApplyRestrictionsDto,
  ConnectChannelDto,
  CreateCalendarShareDto,
  CreateChannelRestrictionDto,
  CreateEInvoiceDto,
  CreateRecurringExpenseDto,
  CreateResponseTemplateDto,
  PropertyScopedDto,
  ResyncChannelsDto,
  SimulateDynamicPricingDto,
  TrackGuideOpenDto,
  TrackHelpSearchDto,
  UpdateAccountPasswordDto,
  UpdateAccountProfileDto,
  UpdateChannelRestrictionDto,
  UpdateEInvoiceDto,
  UpdateRecurringExpenseDto,
  UpsertAllocationRuleDto,
} from './dto/portal.dto';

@ApiTags('Portal')
@Controller('dashboard/portal')
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@ApiBearerAuth()
@Roles(...STAFF_ROLES)
// Every property route carries @RequirePermission (same keys as the matching module); the
// account/* and help/* routes act on the caller themselves and need none.
export class PortalController {
  constructor(
    private readonly portalService: PortalService,
    private readonly users: UserService,
  ) {}

  @Get('calendar/monthly')
  @RequirePermission('entity.booking', 'view')
  @ApiOperation({ summary: 'Get monthly calendar analytics' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'year', required: false })
  @ApiQuery({ name: 'month', required: false })
  getMonthlyCalendar(
    @Query('propertyId') propertyId: string,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    return this.portalService.getMonthlyCalendar(
      propertyId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );
  }

  @Get('calendar/monthly/export')
  @RequirePermission('entity.booking', 'view')
  @ApiOperation({ summary: 'Export monthly calendar data' })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'year', required: false })
  @ApiQuery({ name: 'month', required: false })
  exportMonthlyCalendar(
    @Req() req: RequestWithUser,
    @Query('propertyId') propertyId: string,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    return this.portalService.exportMonthlyCalendar(
      propertyId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
      req.user.id,
    );
  }

  @Get('calendar/share')
  @RequirePermission('entity.booking', 'view')
  @ApiOperation({ summary: 'Get calendar share links' })
  @ApiQuery({ name: 'propertyId', required: true })
  getCalendarShare(@Query('propertyId') propertyId: string) {
    return this.portalService.getCalendarShares(propertyId);
  }

  @Post('calendar/share')
  @RequirePermission('entity.booking', 'manage')
  @ApiOperation({ summary: 'Create a calendar share link' })
  createCalendarShare(
    @Req() req: RequestWithUser,
    @Body() dto: CreateCalendarShareDto,
  ) {
    return this.portalService.createCalendarShare(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Patch('calendar/share/:id/revoke')
  @RequirePermission('entity.booking', 'manage')
  @ApiOperation({ summary: 'Revoke a calendar share link' })
  revokeCalendarShare(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: PropertyScopedDto,
  ) {
    return this.portalService.revokeCalendarShare(
      dto.propertyId,
      id,
      req.user.id,
    );
  }

  @Get('channel-manager/restrictions')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get channel restrictions overview' })
  @ApiQuery({ name: 'propertyId', required: true })
  getChannelRestrictions(@Query('propertyId') propertyId: string) {
    return this.portalService.getChannelRestrictions(propertyId);
  }

  @Post('channel-manager/restrictions')
  @RequirePermission('entity.channel_manager', 'create')
  @ApiOperation({ summary: 'Create channel restriction' })
  createChannelRestriction(
    @Req() req: RequestWithUser,
    @Body() dto: CreateChannelRestrictionDto,
  ) {
    return this.portalService.createChannelRestriction(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Patch('channel-manager/restrictions/:id')
  @RequirePermission('entity.channel_manager', 'update')
  @ApiOperation({ summary: 'Update channel restriction' })
  updateChannelRestriction(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateChannelRestrictionDto,
  ) {
    return this.portalService.updateChannelRestriction(
      dto.propertyId,
      id,
      req.user.id,
      dto,
    );
  }

  @Post('channel-manager/restrictions/bulk-apply')
  @RequirePermission('entity.channel_manager', 'update')
  @ApiOperation({ summary: 'Bulk apply status for restrictions' })
  bulkApplyRestrictions(
    @Req() req: RequestWithUser,
    @Body() dto: BulkApplyRestrictionsDto,
  ) {
    return this.portalService.bulkApplyChannelRestrictions(
      dto.propertyId,
      req.user.id,
      dto.ids || [],
      dto.status,
    );
  }

  @Delete('channel-manager/restrictions/:id')
  @RequirePermission('entity.channel_manager', 'delete')
  @ApiOperation({ summary: 'Delete channel restriction' })
  @ApiQuery({ name: 'propertyId', required: true })
  deleteChannelRestriction(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('propertyId') propertyId: string,
  ) {
    return this.portalService.deleteChannelRestriction(
      propertyId,
      id,
      req.user.id,
    );
  }

  @Get('channel-manager/messages')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get channel inbox messages' })
  @ApiQuery({ name: 'propertyId', required: true })
  getChannelMessages(@Query('propertyId') propertyId: string) {
    return this.portalService.getChannelMessages(propertyId);
  }

  @Get('channel-manager/messages/templates')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get message response templates' })
  @ApiQuery({ name: 'propertyId', required: true })
  getMessageTemplates(@Query('propertyId') propertyId: string) {
    return this.portalService.getMessageTemplates(propertyId);
  }

  @Delete('channel-manager/messages/templates/:id')
  @RequirePermission('entity.channel_manager', 'delete')
  @ApiOperation({ summary: 'Delete message response template' })
  @ApiQuery({ name: 'propertyId', required: true })
  deleteMessageTemplate(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('propertyId') propertyId: string,
  ) {
    return this.portalService.deleteMessageTemplate(
      propertyId,
      id,
      req.user.id,
    );
  }

  @Post('channel-manager/messages/:id/assign')
  @RequirePermission('entity.channel_manager', 'update')
  @ApiOperation({ summary: 'Assign a message to staff' })
  assignChannelMessage(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: AssignChannelMessageDto,
  ) {
    return this.portalService.assignChannelMessage(
      dto.propertyId,
      id,
      req.user.id,
      dto,
    );
  }

  @Post('channel-manager/messages/template')
  @RequirePermission('entity.channel_manager', 'create')
  @ApiOperation({ summary: 'Create message response template' })
  createMessageTemplate(
    @Req() req: RequestWithUser,
    @Body() dto: CreateResponseTemplateDto,
  ) {
    return this.portalService.createMessageTemplate(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Get('channel-manager/allocation')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get channel allocation overview' })
  @ApiQuery({ name: 'propertyId', required: true })
  getChannelAllocation(@Query('propertyId') propertyId: string) {
    return this.portalService.getChannelAllocation(propertyId);
  }

  @Post('channel-manager/allocation/recalculate')
  @RequirePermission('entity.channel_manager', 'update')
  @ApiOperation({ summary: 'Recalculate channel allocation' })
  recalculateAllocation(
    @Req() req: RequestWithUser,
    @Body() dto: PropertyScopedDto,
  ) {
    return this.portalService.recalculateAllocation(
      dto.propertyId,
      req.user.id,
    );
  }

  @Post('channel-manager/allocation/rule')
  @RequirePermission('entity.channel_manager', 'update')
  @ApiOperation({ summary: 'Create or update allocation rule' })
  upsertAllocationRule(
    @Req() req: RequestWithUser,
    @Body() dto: UpsertAllocationRuleDto,
  ) {
    return this.portalService.upsertAllocationRule(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Get('channel-manager/reviews')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get channel reviews overview' })
  @ApiQuery({ name: 'propertyId', required: true })
  getChannelReviews(@Query('propertyId') propertyId: string) {
    return this.portalService.getChannelReviews(propertyId);
  }

  @Post('channel-manager/reviews/export')
  @RequirePermission('entity.channel_manager', 'export')
  @ApiOperation({ summary: 'Export channel reviews' })
  exportChannelReviews(
    @Req() req: RequestWithUser,
    @Body() dto: PropertyScopedDto,
  ) {
    return this.portalService.exportChannelReviews(dto.propertyId, req.user.id);
  }

  @Post('channel-manager/reviews/template')
  @RequirePermission('entity.channel_manager', 'create')
  @ApiOperation({ summary: 'Create review response template' })
  createReviewTemplate(
    @Req() req: RequestWithUser,
    @Body() dto: CreateResponseTemplateDto,
  ) {
    return this.portalService.createReviewTemplate(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Get('channel-manager/reviews/templates')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get review response templates' })
  @ApiQuery({ name: 'propertyId', required: true })
  getReviewTemplates(@Query('propertyId') propertyId: string) {
    return this.portalService.getReviewTemplates(propertyId);
  }

  @Delete('channel-manager/reviews/templates/:id')
  @RequirePermission('entity.channel_manager', 'delete')
  @ApiOperation({ summary: 'Delete review response template' })
  @ApiQuery({ name: 'propertyId', required: true })
  deleteReviewTemplate(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('propertyId') propertyId: string,
  ) {
    return this.portalService.deleteReviewTemplate(
      propertyId,
      id,
      req.user.id,
    );
  }

  @Get('channel-manager/dynamic-pricing')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get dynamic pricing overview' })
  @ApiQuery({ name: 'propertyId', required: true })
  getDynamicPricing(@Query('propertyId') propertyId: string) {
    return this.portalService.getDynamicPricing(propertyId);
  }

  @Post('channel-manager/dynamic-pricing/simulate')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Simulate dynamic pricing changes' })
  simulateDynamicPricing(
    @Req() req: RequestWithUser,
    @Body() dto: SimulateDynamicPricingDto,
  ) {
    return this.portalService.simulateDynamicPricing(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Post('channel-manager/dynamic-pricing/apply')
  @RequirePermission('entity.channel_manager', 'manage')
  @ApiOperation({ summary: 'Apply dynamic pricing to room type' })
  applyDynamicPricing(
    @Req() req: RequestWithUser,
    @Body() dto: ApplyDynamicPricingDto,
  ) {
    return this.portalService.applyDynamicPricing(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Get('channel-manager/history')
  @RequirePermission('entity.channel_manager', 'view')
  @ApiOperation({ summary: 'Get channel sync history' })
  @ApiQuery({ name: 'propertyId', required: true })
  getChannelHistory(@Query('propertyId') propertyId: string) {
    return this.portalService.getChannelHistory(propertyId);
  }

  @Get('channel-manager/history/export')
  @RequirePermission('entity.channel_manager', 'export')
  @ApiOperation({ summary: 'Export channel history data' })
  exportChannelHistory(
    @Req() req: RequestWithUser,
    @Query('propertyId') propertyId: string,
  ) {
    return this.portalService.exportChannelHistory(propertyId, req.user.id);
  }

  @Post('channel-manager/history/resync')
  @RequirePermission('entity.channel_manager', 'manage')
  @ApiOperation({ summary: 'Trigger manual re-sync' })
  resyncChannels(@Req() req: RequestWithUser, @Body() dto: ResyncChannelsDto) {
    return this.portalService.resyncChannels(
      dto.propertyId,
      req.user,
      dto.channelId,
    );
  }

  @Post('channel-manager/channels/connect')
  @RequirePermission('entity.channel_manager', 'create')
  @ApiOperation({ summary: 'Connect a new OTA channel from portal page' })
  connectChannel(@Req() req: RequestWithUser, @Body() dto: ConnectChannelDto) {
    return this.portalService.connectChannel(dto.propertyId, req.user, dto);
  }

  @Post('channel-manager/channels/:id/refresh')
  @RequirePermission('entity.channel_manager', 'manage')
  @ApiOperation({ summary: 'Refresh single OTA channel' })
  refreshChannel(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: PropertyScopedDto,
  ) {
    return this.portalService.refreshChannel(dto.propertyId, id, req.user);
  }

  @Get('finance/recurring')
  @RequirePermission('entity.finance', 'view')
  @ApiOperation({ summary: 'Get recurring expenses' })
  @ApiQuery({ name: 'propertyId', required: true })
  getRecurringExpenses(@Query('propertyId') propertyId: string) {
    return this.portalService.getRecurringExpenses(propertyId);
  }

  @Post('finance/recurring')
  @RequirePermission('entity.finance', 'create')
  @ApiOperation({ summary: 'Create recurring expense entry' })
  createRecurringExpense(
    @Req() req: RequestWithUser,
    @Body() dto: CreateRecurringExpenseDto,
  ) {
    return this.portalService.createRecurringExpense(
      dto.propertyId,
      req.user.id,
      dto,
    );
  }

  @Patch('finance/recurring/:id')
  @RequirePermission('entity.finance', 'update')
  @ApiOperation({ summary: 'Update recurring expense entry' })
  updateRecurringExpense(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateRecurringExpenseDto,
  ) {
    return this.portalService.updateRecurringExpense(
      dto.propertyId,
      id,
      req.user.id,
      dto,
    );
  }

  @Delete('finance/recurring/:id')
  @RequirePermission('entity.finance', 'delete')
  @ApiOperation({ summary: 'Delete recurring expense entry' })
  @ApiQuery({ name: 'propertyId', required: true })
  deleteRecurringExpense(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('propertyId') propertyId: string,
  ) {
    return this.portalService.deleteRecurringExpense(
      propertyId,
      id,
      req.user.id,
    );
  }

  @Get('finance/e-invoices')
  @RequirePermission('entity.e_invoice', 'view')
  @ApiOperation({ summary: 'Get e-invoices list' })
  @ApiQuery({ name: 'propertyId', required: true })
  getEInvoices(@Query('propertyId') propertyId: string) {
    return this.portalService.getEInvoices(propertyId);
  }

  @Post('finance/e-invoices')
  @RequirePermission('entity.e_invoice', 'create')
  @ApiOperation({ summary: 'Create manual e-invoice entry' })
  createEInvoice(@Req() req: RequestWithUser, @Body() dto: CreateEInvoiceDto) {
    return this.portalService.createEInvoice(dto.propertyId, req.user.id, dto);
  }

  @Patch('finance/e-invoices/:id')
  @RequirePermission('entity.e_invoice', 'update')
  @ApiOperation({ summary: 'Update or issue manual e-invoice draft' })
  updateEInvoice(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateEInvoiceDto,
  ) {
    return this.portalService.updateEInvoice(
      dto.propertyId,
      id,
      req.user.id,
      dto,
    );
  }

  @Delete('finance/e-invoices/:id')
  @RequirePermission('entity.e_invoice', 'delete')
  @ApiOperation({ summary: 'Delete manual e-invoice draft' })
  @ApiQuery({ name: 'propertyId', required: true })
  deleteEInvoice(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('propertyId') propertyId: string,
  ) {
    return this.portalService.deleteEInvoice(propertyId, id, req.user.id);
  }

  @Post('finance/e-invoices/sync')
  @RequirePermission('entity.e_invoice', 'update')
  @ApiOperation({ summary: 'Sync e-invoices to provider' })
  syncEInvoices(@Req() req: RequestWithUser, @Body() dto: PropertyScopedDto) {
    return this.portalService.syncEInvoices(dto.propertyId, req.user.id);
  }

  @Get('account/summary')
  @ApiOperation({ summary: 'Get account summary for current user' })
  getAccountSummary(@Req() req: RequestWithUser) {
    return this.portalService.getAccountSummary(req.user.id);
  }

  @Patch('account/profile')
  @ApiOperation({ summary: 'Update current user profile from portal page' })
  updateAccountProfile(
    @Req() req: RequestWithUser,
    @Body() dto: UpdateAccountProfileDto,
  ) {
    return this.portalService.updateAccountProfile(req.user.id, dto);
  }

  @Patch('account/password')
  @ApiOperation({ summary: 'Update current user password from portal page' })
  updateAccountPassword(
    @Req() req: RequestWithUser,
    @Body() dto: UpdateAccountPasswordDto,
  ) {
    return this.portalService.updateAccountPassword(req.user.id, dto);
  }

  @Post('account/logout-all')
  @ApiOperation({ summary: 'Logout all sessions for current user' })
  async logoutAll(@Req() req: RequestWithUser) {
    // Also rejects access tokens already issued, not just the stored refresh token
    await this.users.revokeSessions(req.user.id);
    return this.portalService.logoutAllSessions(req.user.id);
  }

  @Get('help/faqs')
  @ApiOperation({ summary: 'Get help faqs and live support stats' })
  @ApiQuery({ name: 'propertyId', required: false })
  getHelpFaq(@Query('propertyId') propertyId?: string) {
    return this.portalService.getHelpFaq(propertyId);
  }

  @Post('help/search')
  @ApiOperation({ summary: 'Track help search from portal' })
  trackHelpSearch(
    @Req() req: RequestWithUser,
    @Body() dto: TrackHelpSearchDto,
  ) {
    return this.portalService.trackHelpSearch(dto.propertyId, req.user.id, dto);
  }

  @Post('help/guide/open')
  @ApiOperation({ summary: 'Track opening quick guide' })
  trackGuideOpen(@Req() req: RequestWithUser, @Body() dto: TrackGuideOpenDto) {
    return this.portalService.trackGuideOpen(dto.propertyId, req.user.id, dto);
  }
}
