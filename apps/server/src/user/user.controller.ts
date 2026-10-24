import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Request,
  ForbiddenException,
  Query,
} from '@nestjs/common';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { CreateInternalUserDto } from './dto/create-internal-user.dto';
import { UpdateInternalUserDto } from './dto/update-internal-user.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { ROLE } from './enum/role';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { CreateUserAddressDto } from './dto/create-user-address.dto';
import { UpdateUserAddressDto } from './dto/update-user-address.dto';
import { AuditLog } from '../audit-log/decorators/audit-log.decorator';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';

@ApiTags('Users')
@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) { }

  // ── Admin-only user management ────────────────────────────────────────────

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create user — Admin only' })
  @AuditLog('CREATE_USER')
  create(@Body() dto: CreateUserDto) {
    return this.userService.create(dto, ROLE.CUSTOMER);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List all users — Admin only' })
  findAll() {
    return this.userService.findAll();
  }

  // ── Current user profile ──────────────────────────────────────────────────

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user profile' })
  getProfile(@Request() req: RequestWithUser) {
    return this.userService.findOne(req.user.id);
  }

  // ── Internal user (staff) management scoped to property ──────────────────
  // NOTE: 'internal' route MUST be declared before ':id' to avoid route conflict

  @Get('internal')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.user', 'view')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List internal users for current property' })
  listInternalUsers(@Request() req: RequestWithUser, @Query('propertyId') requestedPropertyId?: string) {
    // Admin without a selected property sees all users; property-scoped users see their property
    if (req.user.role === ROLE.ADMIN && !requestedPropertyId && !req.user.propertyId) {
      return this.userService.findAll();
    }
    return this.userService.findInternalUsersByProperty(
      this.resolveStaffPropertyId(req, requestedPropertyId),
    );
  }

  @Post('internal')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.user', 'create')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create internal user (staff) for current property' })
  @AuditLog('CREATE_INTERNAL_USER')
  createInternalUser(
    @Body() dto: CreateInternalUserDto,
    @Request() req: RequestWithUser,
    @Query('propertyId') requestedPropertyId?: string,
  ) {
    const propertyId = this.resolveStaffPropertyId(req, requestedPropertyId);
    return this.userService.createInternalUser(req.user, propertyId, dto);
  }

  @Patch('internal/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.user', 'update')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update internal user' })
  @AuditLog('UPDATE_INTERNAL_USER')
  updateInternalUser(
    @Param('id') id: string,
    @Body() dto: UpdateInternalUserDto,
    @Request() req: RequestWithUser,
    @Query('propertyId') requestedPropertyId?: string,
  ) {
    const propertyId = this.resolveStaffPropertyId(req, requestedPropertyId);
    return this.userService.updateInternalUser(req.user, id, propertyId, dto);
  }

  @Delete('internal/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.user', 'delete')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete internal user' })
  @AuditLog('DELETE_INTERNAL_USER')
  removeInternalUser(
    @Param('id') id: string,
    @Request() req: RequestWithUser,
    @Query('propertyId') requestedPropertyId?: string,
  ) {
    const propertyId = this.resolveStaffPropertyId(req, requestedPropertyId);
    return this.userService.removeInternalUser(req.user, id, propertyId);
  }

  @Post('internal/:id/toggle-lock')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionGuard)
  @Roles(ROLE.INTERNAL_USER, ROLE.ADMIN)
  @RequirePermission('entity.user', 'manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lock/unlock internal user account' })
  @AuditLog('TOGGLE_LOCK_INTERNAL_USER')
  toggleInternalUserLock(
    @Param('id') id: string,
    @Request() req: RequestWithUser,
    @Query('propertyId') requestedPropertyId?: string,
  ) {
    const propertyId = this.resolveStaffPropertyId(req, requestedPropertyId);
    return this.userService.toggleInternalUserLock(req.user, id, propertyId);
  }

  /** Staff routes act on the caller's own property; only a system admin may pick one via ?propertyId= */
  private resolveStaffPropertyId(req: RequestWithUser, requestedPropertyId?: string): string {
    const propertyId =
      req.user.role === ROLE.ADMIN ? requestedPropertyId || req.user.propertyId : req.user.propertyId;
    if (!propertyId) throw new ForbiddenException('No property associated with this account');
    return propertyId;
  }

  // ── Admin-only user management (param routes AFTER static routes) ────────

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get user by ID — Admin only' })
  findOne(@Param('id') id: string) {
    return this.userService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update user — Admin only' })
  @AuditLog('UPDATE_USER')
  update(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.userService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete user — Admin only' })
  @AuditLog('DELETE_USER')
  remove(@Param('id') id: string) {
    return this.userService.remove(id);
  }

  // ── Address management ────────────────────────────────────────────────────

  @Post('address')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add a new address' })
  @AuditLog('CREATE_USER_ADDRESS')
  addAddress(@Request() req: RequestWithUser, @Body() dto: CreateUserAddressDto) {
    return this.userService.createUserAddress(req.user.id, dto);
  }

  @Get('address')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get all my addresses' })
  getAddresses(@Request() req: RequestWithUser) {
    return this.userService.getUserAddresses(req.user.id);
  }

  @Get('address/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get specific address' })
  async getAddress(@Request() req: RequestWithUser, @Param('id') addressId: string) {
    const address = await this.userService.getUserAddress(req.user.id, addressId);
    if (address.userId !== req.user.id) {
      throw new ForbiddenException('You do not have access to this address');
    }
    return address;
  }

  @Patch('address/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @AuditLog('UPDATE_USER_ADDRESS')
  @ApiOperation({ summary: 'Update address' })
  async updateAddress(
    @Request() req: RequestWithUser,
    @Param('id') addressId: string,
    @Body() dto: UpdateUserAddressDto,
  ) {
    const address = await this.userService.getUserAddress(req.user.id, addressId);
    if (address.userId !== req.user.id) {
      throw new ForbiddenException('You do not have access to this address');
    }
    return this.userService.updateUserAddress(req.user.id, addressId, dto);
  }

  @Delete('address/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete address' })
  @AuditLog('DELETE_USER_ADDRESS')
  async deleteAddress(@Request() req: RequestWithUser, @Param('id') addressId: string) {
    const address = await this.userService.getUserAddress(req.user.id, addressId);
    if (address.userId !== req.user.id) {
      throw new ForbiddenException('You do not have access to this address');
    }
    return this.userService.deleteUserAddress(req.user.id, addressId);
  }
}
