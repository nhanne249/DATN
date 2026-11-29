import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { MANAGEMENT_ROLES } from '../auth/constants/role-groups.constant';
import { AutomationService } from './automation.service';
import {
  CreateEmailTemplateDto,
  UpdateEmailTemplateDto,
  CreateAutomationFlowDto,
  UpdateAutomationFlowDto,
} from './dto/automation.dto';
import { AuditLog } from '../audit-log/decorators/audit-log.decorator';

@ApiTags('Automation')
@Controller('automation')
// The dashboard serves automation under the Tasks module (settings/automation → page.tasks)
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@ApiBearerAuth()
export class AutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('templates')
  @RequirePermission('entity.task', 'view')
  @Roles(...MANAGEMENT_ROLES)
  @ApiOperation({ summary: 'Get all email templates' })
  findAllTemplates(@Query('propertyId') propertyId: string) {
    return this.automationService.findAllTemplates(propertyId);
  }

  @Post('templates')
  @RequirePermission('entity.task', 'manage')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('CREATE_EMAIL_TEMPLATE')
  @ApiOperation({ summary: 'Create an email template' })
  createTemplate(@Body() dto: CreateEmailTemplateDto) {
    return this.automationService.createTemplate(dto);
  }

  @Patch('templates/:id')
  @RequirePermission('entity.task', 'manage')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('UPDATE_EMAIL_TEMPLATE')
  @ApiOperation({ summary: 'Update an email template' })
  updateTemplate(
    @Param('id') id: string,
    @Body() dto: UpdateEmailTemplateDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.automationService.updateTemplate(
      id,
      dto,
      queryPropertyId || bodyPropertyId,
    );
  }

  @Delete('templates/:id')
  @RequirePermission('entity.task', 'manage')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('DELETE_EMAIL_TEMPLATE')
  @ApiOperation({ summary: 'Delete an email template' })
  deleteTemplate(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.automationService.deleteTemplate(id, propertyId);
  }

  @Get('flows')
  @RequirePermission('entity.task', 'view')
  @Roles(...MANAGEMENT_ROLES)
  @ApiOperation({ summary: 'Get all automation flows' })
  findAllFlows(@Query('propertyId') propertyId: string) {
    return this.automationService.findAllFlows(propertyId);
  }

  @Post('flows')
  @RequirePermission('entity.task', 'manage')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('CREATE_AUTOMATION_FLOW')
  @ApiOperation({ summary: 'Create an automation flow' })
  createFlow(@Body() dto: CreateAutomationFlowDto) {
    return this.automationService.createFlow(dto);
  }

  @Patch('flows/:id')
  @RequirePermission('entity.task', 'manage')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('UPDATE_AUTOMATION_FLOW')
  @ApiOperation({ summary: 'Update an automation flow' })
  updateFlow(
    @Param('id') id: string,
    @Body() dto: UpdateAutomationFlowDto,
    @Query('propertyId') queryPropertyId?: string,
    @Body('propertyId') bodyPropertyId?: string,
  ) {
    return this.automationService.updateFlow(
      id,
      dto,
      queryPropertyId || bodyPropertyId,
    );
  }

  @Delete('flows/:id')
  @RequirePermission('entity.task', 'manage')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('DELETE_AUTOMATION_FLOW')
  @ApiOperation({ summary: 'Delete an automation flow' })
  deleteFlow(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.automationService.deleteFlow(id, propertyId);
  }
}
