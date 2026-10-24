import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import {
  MANAGEMENT_ROLES,
  STAFF_ROLES,
} from '../auth/constants/role-groups.constant';
import { AssetService } from './asset.service';
import {
  CreateAssetSchemaDto,
} from './dto/create-asset-schema.dto';
import { UpdateAssetSchemaDto } from './dto/update-asset-schema.dto';
import { CreateRoomAssetDto } from './dto/create-room-asset.dto';
import { UpdateRoomAssetDto } from './dto/update-room-asset.dto';
import { BulkRoomAssetDto } from './dto/bulk-room-asset.dto';
import { AuditLog } from '../audit-log/decorators/audit-log.decorator';

@ApiTags('Asset Schemas')
@Controller('asset-schemas')
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@ApiBearerAuth()
export class AssetController {
  constructor(private readonly assetService: AssetService) {}

  // ── Schemas ───────────────────────────────────────────────────────────────

  @Get()
  @Roles(...STAFF_ROLES)
  @ApiOperation({ summary: 'Get all asset schemas for a property' })
  @ApiQuery({ name: 'propertyId', required: true })
  @RequirePermission('entity.room', 'view')
  findAllSchemas(@Query('propertyId') propertyId: string) {
    return this.assetService.findAllSchemas(propertyId);
  }

  @Get(':id')
  @Roles(...STAFF_ROLES)
  @ApiOperation({ summary: 'Get an asset schema by ID' })
  @RequirePermission('entity.room', 'view')
  findOneSchema(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.assetService.findOneSchema(id, propertyId);
  }

  @Post()
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('CREATE_ASSET_SCHEMA')
  @ApiOperation({ summary: 'Create an asset schema' })
  @RequirePermission('entity.room', 'create')
  createSchema(@Body() dto: CreateAssetSchemaDto) {
    return this.assetService.createSchema(dto);
  }

  @Patch(':id')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('UPDATE_ASSET_SCHEMA')
  @ApiOperation({ summary: 'Update an asset schema' })
  @RequirePermission('entity.room', 'update')
  updateSchema(
    @Param('id') id: string,
    @Body() dto: UpdateAssetSchemaDto,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    return this.assetService.updateSchema(
      id,
      dto,
      queryPropertyId || dto.propertyId,
    );
  }

  @Delete(':id')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('DELETE_ASSET_SCHEMA')
  @ApiOperation({ summary: 'Delete an asset schema' })
  @RequirePermission('entity.room', 'delete')
  removeSchema(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.assetService.removeSchema(id, propertyId);
  }
}

@ApiTags('Room Assets')
@Controller('room-assets')
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@ApiBearerAuth()
export class RoomAssetController {
  constructor(private readonly assetService: AssetService) {}

  @Get()
  @Roles(...STAFF_ROLES)
  @ApiOperation({ summary: 'Get all assets for a room' })
  @ApiQuery({ name: 'roomId', required: false })
  @ApiQuery({ name: 'propertyId', required: false })
  @RequirePermission('entity.room', 'view')
  findRoomAssets(
    @Query('roomId') roomId?: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.assetService.findRoomAssets(roomId, propertyId);
  }

  @Get(':id')
  @Roles(...STAFF_ROLES)
  @ApiOperation({ summary: 'Get a room asset by ID' })
  @RequirePermission('entity.room', 'view')
  findOneRoomAsset(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.assetService.findOneRoomAsset(id, propertyId);
  }

  @Post()
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('CREATE_ROOM_ASSET')
  @ApiOperation({ summary: 'Add an asset to a room' })
  @RequirePermission('entity.room', 'update')
  createRoomAsset(@Body() dto: CreateRoomAssetDto) {
    return this.assetService.createRoomAsset(dto);
  }

  @Patch(':id')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('UPDATE_ROOM_ASSET')
  @ApiOperation({ summary: 'Update a room asset' })
  @RequirePermission('entity.room', 'update')
  updateRoomAsset(
    @Param('id') id: string,
    @Body() dto: UpdateRoomAssetDto,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    return this.assetService.updateRoomAsset(
      id,
      dto,
      queryPropertyId || dto.propertyId,
    );
  }

  @Delete(':id')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('DELETE_ROOM_ASSET')
  @ApiOperation({ summary: 'Remove an asset from a room' })
  @RequirePermission('entity.room', 'delete')
  removeRoomAsset(
    @Param('id') id: string,
    @Query('propertyId') propertyId?: string,
  ) {
    return this.assetService.removeRoomAsset(id, propertyId);
  }

  @Put('bulk')
  @Roles(...MANAGEMENT_ROLES)
  @AuditLog('BULK_UPSERT_ROOM_ASSETS')
  @ApiOperation({ summary: 'Bulk replace all assets for a room' })
  @RequirePermission('entity.room', 'update')
  bulkUpsert(@Body() dto: BulkRoomAssetDto) {
    return this.assetService.bulkUpsertRoomAssets(
      dto.roomId,
      dto.propertyId,
      dto.assets,
    );
  }
}
