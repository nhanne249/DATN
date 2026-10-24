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
import { RoomService } from './room.service';
import { CreateRoomTypeDto } from './dto/create-room-type.dto';
import { UpdateRoomTypeDto } from './dto/update-room-type.dto';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { RoomType } from './entities/room-type.entity';
import { Room } from './entities/room.entity';
import { ScopedPropertyId } from '../booking/scoped-property-id.decorator';
import { AuditLog } from '../audit-log/decorators/audit-log.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { STAFF_ROLES } from '../auth/constants/role-groups.constant';

@ApiTags('Rooms')
@Controller('rooms')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@Roles(...STAFF_ROLES)
export class RoomController {
  constructor(private readonly roomService: RoomService) {}

  // Room Types
  @Post('types')
  @AuditLog('CREATE_ROOM_TYPE')
  @ApiOperation({ summary: 'Create a new room type' })
  @ApiResponse({ status: 201, type: RoomType })
  @RequirePermission('entity.room', 'create')
  createType(@Body() dto: CreateRoomTypeDto) {
    return this.roomService.createType(dto);
  }

  @Get('types')
  @ApiOperation({ summary: 'Get all room types' })
  @ApiQuery({ name: 'propertyId', required: false })
  @ApiResponse({ status: 200, type: [RoomType] })
  @RequirePermission('entity.room', 'view')
  findAllTypes(@Query('propertyId') propertyId?: string) {
    return this.roomService.findAllTypes(propertyId);
  }

  @Get('types/:id')
  @ApiOperation({ summary: 'Get a room type by ID' })
  @ApiResponse({ status: 200, type: RoomType })
  @RequirePermission('entity.room', 'view')
  findOneType(@Param('id', ParseUUIDPipe) id: string, @ScopedPropertyId() propertyId?: string) {
    return this.roomService.findOneType(id, propertyId);
  }

  @Patch('types/:id')
  @AuditLog('UPDATE_ROOM_TYPE')
  @ApiOperation({ summary: 'Update a room type' })
  @ApiResponse({ status: 200, type: RoomType })
  @RequirePermission('entity.room', 'update')
  updateType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoomTypeDto,
    @ScopedPropertyId() propertyId?: string,
  ) {
    return this.roomService.updateType(id, dto, propertyId);
  }

  @Delete('types/:id')
  @AuditLog('DELETE_ROOM_TYPE')
  @ApiOperation({ summary: 'Delete a room type' })
  @ApiResponse({ status: 200, description: 'Room type deleted successfully' })
  @RequirePermission('entity.room', 'delete')
  removeType(@Param('id', ParseUUIDPipe) id: string, @ScopedPropertyId() propertyId?: string) {
    return this.roomService.removeType(id, propertyId);
  }

  // Rooms
  @Post()
  @AuditLog('CREATE_ROOM')
  @ApiOperation({ summary: 'Create a new room' })
  @ApiResponse({ status: 201, type: Room })
  @RequirePermission('entity.room', 'create')
  createRoom(@Body() dto: CreateRoomDto) {
    return this.roomService.createRoom(dto);
  }

  @Get()
  @ApiOperation({ summary: 'Get all rooms' })
  @ApiQuery({ name: 'roomTypeId', required: false })
  @ApiQuery({ name: 'propertyId', required: false })
  @ApiResponse({ status: 200, type: [Room] })
  @RequirePermission('entity.room', 'view')
  findAllRooms(
    @Query('roomTypeId') roomTypeId?: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.roomService.findAllRooms(roomTypeId, propertyId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a room by ID' })
  @ApiResponse({ status: 200, type: Room })
  @RequirePermission('entity.room', 'view')
  findOneRoom(@Param('id', ParseUUIDPipe) id: string, @ScopedPropertyId() propertyId?: string) {
    return this.roomService.findOneRoom(id, propertyId);
  }

  @Patch(':id')
  @AuditLog('UPDATE_ROOM')
  @ApiOperation({ summary: 'Update a room' })
  @ApiResponse({ status: 200, type: Room })
  @RequirePermission('entity.room', 'update')
  updateRoom(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoomDto,
    @ScopedPropertyId() propertyId?: string,
  ) {
    return this.roomService.updateRoom(id, dto, propertyId);
  }

  @Delete(':id')
  @AuditLog('DELETE_ROOM')
  @ApiOperation({ summary: 'Delete a room' })
  @ApiResponse({ status: 200, description: 'Room deleted successfully' })
  @RequirePermission('entity.room', 'delete')
  removeRoom(@Param('id', ParseUUIDPipe) id: string, @ScopedPropertyId() propertyId?: string) {
    return this.roomService.removeRoom(id, propertyId);
  }
}
