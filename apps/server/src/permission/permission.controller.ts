import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Request,
  UseGuards,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody } from '@nestjs/swagger';
import {
  IsArray,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PermissionService } from './permission.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { ROLE } from '../user/enum/role';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';

// ── DTOs ─────────────────────────────────────────────────────────────────────

class PermissionEntryDto {
  @IsString()
  resourceKey: string;

  @IsArray()
  @IsString({ each: true })
  actions: string[];
}

class CreateCustomRoleDto {
  @IsString()
  @Length(1, 100)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  modules?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermissionEntryDto)
  permissions?: PermissionEntryDto[];
}

class UpdateCustomRoleDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  modules?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermissionEntryDto)
  permissions?: PermissionEntryDto[];
}

class AssignCustomRoleDto {
  // Optional: null unassigns; a string must match the :id path param
  @IsOptional()
  @IsString()
  customRoleId?: string | null;

  @IsOptional()
  @IsString()
  propertyId?: string;
}

// ── Controller ────────────────────────────────────────────────────────────────

@ApiTags('Permissions')
@Controller('permissions')
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  // ── Resources ────────────────────────────────────────────────────────────

  @Get('resources')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List all permission resources' })
  getResources() {
    return this.permissionService.getAllResources();
  }

  @Post('resources')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new permission resource' })
  createResource(@Body() dto: { key: string; name: string; type: string }) {
    return this.permissionService.createResource(dto);
  }

  @Patch('resources/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a permission resource' })
  updateResource(
    @Param('id') id: string,
    @Body() dto: { name?: string; type?: string; isActive?: boolean },
  ) {
    return this.permissionService.updateResource(id, dto);
  }

  @Delete('resources/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a permission resource' })
  deleteResource(@Param('id') id: string) {
    return this.permissionService.deleteResource(id);
  }

  // ── Actions ──────────────────────────────────────────────────────────────

  @Get('actions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List all permission actions' })
  getActions() {
    return this.permissionService.getAllActions();
  }

  @Post('actions')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new permission action' })
  createAction(@Body() dto: { code: string; name: string }) {
    return this.permissionService.createAction(dto);
  }

  @Patch('actions/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a permission action' })
  updateAction(
    @Param('id') id: string,
    @Body() dto: { name?: string; isActive?: boolean },
  ) {
    return this.permissionService.updateAction(id, dto);
  }

  @Delete('actions/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a permission action' })
  deleteAction(@Param('id') id: string) {
    return this.permissionService.deleteAction(id);
  }

  // ── Permission Matrix ────────────────────────────────────────────────────

  @Get('matrix')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get the full permission matrix (roles × resources × actions)',
  })
  getMatrix() {
    return this.permissionService.getFullPermissionMatrix();
  }

  @Put('matrix/:roleId/:resourceId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update allowed actions for a role on a resource' })
  updateMatrixCell(
    @Param('roleId') roleId: string,
    @Param('resourceId') resourceId: string,
    @Body() dto: { actionIds: string[] },
  ) {
    return this.permissionService.updateRolePermission(
      roleId,
      resourceId,
      dto.actionIds,
    );
  }

  @Put('matrix/:roleId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Bulk update all permissions for a role' })
  bulkUpdateMatrix(
    @Param('roleId') roleId: string,
    @Body() dto: { permissions: { resourceId: string; actionIds: string[] }[] },
  ) {
    return this.permissionService.bulkUpdateRolePermissions(
      roleId,
      dto.permissions,
    );
  }

  // ── My Permissions ───────────────────────────────────────────────────────
  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get my effective permissions (page + entity + action)',
  })
  async getMyPermissions(@Request() req: RequestWithUser) {
    const { id, role } = req.user;
    const roleCodes = await this.permissionService.getEffectiveRoleCodes(
      id,
      role,
    );
    const permissions =
      await this.permissionService.getPermissionsForRoles(roleCodes);
    return { role, permissions };
  }

  // ── Custom Roles ─────────────────────────────────────────────────────────

  /** Custom roles act on the caller's own property; only a system admin may pick one via query/body. */
  private resolveTargetPropertyId(
    req: RequestWithUser,
    requestedPropertyId?: string,
  ): string {
    const propertyId =
      req.user.role === ROLE.ADMIN
        ? requestedPropertyId || req.user.propertyId
        : req.user.propertyId;
    if (!propertyId) {
      throw new ForbiddenException('No property associated with this account');
    }
    return propertyId;
  }

  @Get('custom-roles')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.permission', 'view')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List custom roles for current property' })
  getCustomRoles(
    @Request() req: RequestWithUser,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    const propertyId = this.resolveTargetPropertyId(req, queryPropertyId);
    return this.permissionService.getCustomRoles(propertyId);
  }

  @Post('custom-roles')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.permission', 'create')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Create a custom role with fine-grained permissions',
  })
  @ApiBody({ type: CreateCustomRoleDto })
  createCustomRole(
    @Body() dto: CreateCustomRoleDto,
    @Request() req: RequestWithUser,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    const propertyId = this.resolveTargetPropertyId(
      req,
      queryPropertyId || dto.propertyId,
    );
    return this.permissionService.createCustomRole(
      propertyId,
      dto.name,
      dto.description ?? null,
      dto.modules ?? dto.permissions ?? [],
      req.user,
    );
  }

  @Get('custom-roles/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.permission', 'view')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get permissions granted to a specific custom role',
  })
  getCustomRolePermissions(
    @Param('id') id: string,
    @Request() req: RequestWithUser,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    const propertyId = this.resolveTargetPropertyId(req, queryPropertyId);
    return this.permissionService.getCustomRolePermissions(id, propertyId);
  }

  @Patch('custom-roles/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.permission', 'update')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update a custom role name/description/permissions',
  })
  updateCustomRole(
    @Param('id') id: string,
    @Body() dto: UpdateCustomRoleDto,
    @Request() req: RequestWithUser,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    const propertyId = this.resolveTargetPropertyId(
      req,
      queryPropertyId || dto.propertyId,
    );
    return this.permissionService.updateCustomRole(
      id,
      propertyId,
      {
        name: dto.name,
        description: dto.description,
        modules: dto.modules,
        permissions: dto.permissions,
      },
      req.user,
    );
  }

  @Delete('custom-roles/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.permission', 'delete')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a custom role (unassigns from all users)' })
  deleteCustomRole(
    @Param('id') id: string,
    @Request() req: RequestWithUser,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    const propertyId = this.resolveTargetPropertyId(req, queryPropertyId);
    return this.permissionService.deleteCustomRole(id, propertyId, req.user);
  }

  @Patch('custom-roles/:id/assign/:userId')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.permission', 'manage')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Assign custom role :id to a user (body { customRoleId: null } unassigns)',
  })
  assignCustomRole(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: AssignCustomRoleDto,
    @Request() req: RequestWithUser,
    @Query('propertyId') queryPropertyId?: string,
  ) {
    const propertyId = this.resolveTargetPropertyId(
      req,
      queryPropertyId || dto.propertyId,
    );
    if (typeof dto?.customRoleId === 'string' && dto.customRoleId !== id) {
      throw new BadRequestException(
        'customRoleId does not match the role in the URL',
      );
    }
    const customRoleId = dto?.customRoleId === null ? null : id;
    return this.permissionService.assignCustomRoleToUser(
      req.user,
      userId,
      customRoleId,
      propertyId,
    );
  }
}
