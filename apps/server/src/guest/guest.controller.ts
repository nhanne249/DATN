import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { GuestService } from './guest.service';
import { CreateGuestDto } from './dto/create-guest.dto';
import { UpdateGuestDto } from './dto/update-guest.dto';
import { Guest } from './entities/guest.entity';
import { ScopedPropertyId } from '../booking/scoped-property-id.decorator';
import { AuditLog } from '../audit-log/decorators/audit-log.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { STAFF_ROLES } from '../auth/constants/role-groups.constant';

@ApiTags('Guests')
@Controller('guests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@Roles(...STAFF_ROLES)
export class GuestController {
  constructor(private readonly guestService: GuestService) {}

  @Post()
  @AuditLog('CREATE_GUEST')
  @ApiOperation({ summary: 'Create a new guest' })
  @ApiResponse({ status: 201, type: Guest })
  @RequirePermission('entity.customer', 'create')
  create(@Body() dto: CreateGuestDto) {
    return this.guestService.create(dto);
  }

  @Get()
  @ApiOperation({ summary: 'Get all guests' })
  @ApiQuery({ name: 'propertyId', required: false })
  @ApiResponse({ status: 200, type: [Guest] })
  @RequirePermission('entity.customer', 'view')
  findAll(@Query('propertyId') propertyId?: string) {
    return this.guestService.findAll(propertyId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a guest by ID' })
  @ApiResponse({ status: 200, type: Guest })
  @RequirePermission('entity.customer', 'view')
  findOne(@Param('id', ParseUUIDPipe) id: string, @ScopedPropertyId() propertyId?: string) {
    return this.guestService.findOne(id, propertyId);
  }

  @Patch(':id')
  @AuditLog('UPDATE_GUEST')
  @ApiOperation({ summary: 'Update a guest' })
  @ApiResponse({ status: 200, type: Guest })
  @RequirePermission('entity.customer', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGuestDto,
    @ScopedPropertyId() propertyId?: string,
  ) {
    return this.guestService.update(id, dto, propertyId);
  }

  @Delete(':id')
  @AuditLog('DELETE_GUEST')
  @ApiOperation({ summary: 'Delete a guest' })
  @ApiResponse({ status: 200, description: 'Guest deleted successfully' })
  @ApiResponse({ status: 400, description: 'Guest has bookings' })
  @RequirePermission('entity.customer', 'delete')
  remove(@Param('id', ParseUUIDPipe) id: string, @ScopedPropertyId() propertyId?: string) {
    return this.guestService.remove(id, propertyId);
  }
}
