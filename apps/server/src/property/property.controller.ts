import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Request,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiResponse,
} from '@nestjs/swagger';
import { PropertyService } from './property.service';
import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { UpdatePropertySettingsDto } from './dto/update-property-settings.dto';
import { Property } from './entities/property.entity';
import { AuditLog } from '../audit-log/decorators/audit-log.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { MANAGEMENT_ROLES } from '../auth/constants/role-groups.constant';
import { ROLE } from '../user/enum/role';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';

// PropertyAccessGuard pins non-admins to their own property on every /properties/:id route
@ApiTags('Properties')
@Controller('properties')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@Roles(...MANAGEMENT_ROLES)
export class PropertyController {
  constructor(private readonly propertyService: PropertyService) {}

  @Post()
  @Roles(ROLE.ADMIN)
  @AuditLog('CREATE_PROPERTY')
  @ApiOperation({ summary: 'Create a new property — Admin only' })
  @ApiResponse({ status: 201, type: Property })
  create(@Body() dto: CreatePropertyDto) {
    return this.propertyService.create(dto);
  }

  @Get()
  @Roles(ROLE.ADMIN)
  @ApiOperation({ summary: 'Get all properties — Admin only' })
  @ApiResponse({ status: 200, type: [Property] })
  findAll() {
    return this.propertyService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a property by ID (own property; admin: any)' })
  @ApiResponse({ status: 200, type: Property })
  findOne(@Param('id') id: string) {
    return this.propertyService.findOne(id);
  }

  @Patch(':id')
  @RequirePermission('entity.permission', 'update')
  @AuditLog('UPDATE_PROPERTY')
  @ApiOperation({ summary: 'Update a property (slug/status are admin-only and ignored otherwise)' })
  @ApiResponse({ status: 200, type: Property })
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePropertyDto,
    @Request() req: RequestWithUser,
  ) {
    return this.propertyService.update(id, dto, req.user.role === ROLE.ADMIN);
  }

  @Delete(':id')
  @Roles(ROLE.ADMIN)
  @AuditLog('DELETE_PROPERTY')
  @ApiOperation({ summary: 'Delete a property — Admin only' })
  @ApiResponse({ status: 200, description: 'Property deleted successfully' })
  remove(@Param('id') id: string) {
    return this.propertyService.remove(id);
  }

  @Get(':id/settings')
  @ApiOperation({ summary: 'Get property settings' })
  @ApiResponse({ status: 200, description: 'Return property settings' })
  getSettings(@Param('id') id: string) {
    return this.propertyService.getSettings(id);
  }

  @Patch(':id/settings')
  @RequirePermission('entity.permission', 'update')
  @AuditLog('UPDATE_PROPERTY_SETTINGS')
  @ApiOperation({ summary: 'Update property settings' })
  @ApiResponse({ status: 200, description: 'Property settings updated' })
  updateSettings(@Param('id') id: string, @Body() dto: UpdatePropertySettingsDto) {
    return this.propertyService.updateSettings(id, dto);
  }
}
