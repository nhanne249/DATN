import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { PropertyCustomRole } from './entities/property-custom-role.entity';
import { User } from '../user/entities/user.entity';
import { AuthRole } from './entities/auth-role.entity';
import { AuthResource } from './entities/auth-resource.entity';
import { AuthAction } from './entities/auth-action.entity';
import { AuthRolePermission } from './entities/auth-role-permission.entity';
import { AuthUserRole } from './entities/auth-user-role.entity';
import { ROLE } from '../user/enum/role';
import { UserPayload } from '../common/interfaces/request-with-user.interface';
import {
  HOTEL_PERMISSION_CATALOG,
  DEFAULT_POLICY_SEEDS,
} from './permission-catalog';

@Injectable()
export class PermissionService implements OnModuleInit {
  constructor(
    @InjectRepository(PropertyCustomRole)
    private readonly customRoleRepo: Repository<PropertyCustomRole>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(AuthRole)
    private readonly authRoleRepo: Repository<AuthRole>,
    @InjectRepository(AuthResource)
    private readonly authResourceRepo: Repository<AuthResource>,
    @InjectRepository(AuthAction)
    private readonly authActionRepo: Repository<AuthAction>,
    @InjectRepository(AuthRolePermission)
    private readonly authRolePermissionRepo: Repository<AuthRolePermission>,
    @InjectRepository(AuthUserRole)
    private readonly authUserRoleRepo: Repository<AuthUserRole>,
  ) {}

  // ── Seeding & Initialization ─────────────────────────────────────────────

  async onModuleInit() {
    await this.seedSystemRoles();
    await this.seedDefaultActions();
    await this.seedCatalogResources();
    await this.seedDefaultRolePermissions();
  }

  private async seedSystemRoles() {
    const rolesList = [
      { code: ROLE.ADMIN, name: 'Quản trị hệ thống' },
      { code: ROLE.INTERNAL_USER, name: 'Nhân viên nội bộ' },
      { code: ROLE.CUSTOMER, name: 'Khách hàng' },
    ];

    for (const r of rolesList) {
      let role = await this.authRoleRepo.findOne({ where: { code: r.code } });
      if (!role) {
        role = this.authRoleRepo.create({
          code: r.code,
          name: r.name,
          isSystem: true,
          isActive: true,
        });
      } else {
        role.name = r.name;
        role.isSystem = true;
        role.isActive = true;
      }
      await this.authRoleRepo.save(role);
    }
  }

  private async seedDefaultActions() {
    const actionsList = [
      { code: 'view', name: 'Xem' },
      { code: 'create', name: 'Thêm mới' },
      { code: 'update', name: 'Cập nhật' },
      { code: 'delete', name: 'Xóa' },
      { code: 'export', name: 'Xuất dữ liệu' },
      { code: 'manage', name: 'Toàn quyền điều hành' },
    ];

    for (const a of actionsList) {
      let action = await this.authActionRepo.findOne({
        where: { code: a.code },
      });
      if (!action) {
        action = this.authActionRepo.create({
          code: a.code,
          name: a.name,
          isSystem: true,
          isActive: true,
        });
      } else {
        action.name = a.name;
        action.isSystem = true;
        action.isActive = true;
      }
      await this.authActionRepo.save(action);
    }
  }

  private async seedCatalogResources() {
    for (const r of HOTEL_PERMISSION_CATALOG) {
      let resource = await this.authResourceRepo.findOne({
        where: { key: r.key },
      });
      if (!resource) {
        resource = this.authResourceRepo.create({
          key: r.key,
          name: r.name,
          type: r.type,
          channel: 'ADMIN_WEB',
          isLocked: true,
          isActive: true,
        });
      } else {
        resource.name = r.name;
        resource.type = r.type;
        resource.isLocked = true;
      }
      await this.authResourceRepo.save(resource);
    }
  }

  private async seedDefaultRolePermissions() {
    for (const seed of DEFAULT_POLICY_SEEDS) {
      const role = await this.authRoleRepo.findOne({
        where: { code: seed.role },
      });
      const resource = await this.authResourceRepo.findOne({
        where: { key: seed.resource },
      });

      if (role && resource) {
        for (const actCode of seed.actions) {
          const action = await this.authActionRepo.findOne({
            where: { code: actCode },
          });
          if (action) {
            const existing = await this.authRolePermissionRepo.findOne({
              where: {
                roleId: role.id,
                resourceId: resource.id,
                actionId: action.id,
              },
            });
            if (!existing) {
              await this.authRolePermissionRepo.save(
                this.authRolePermissionRepo.create({
                  roleId: role.id,
                  resourceId: resource.id,
                  actionId: action.id,
                  allowed: true,
                }),
              );
            }
          }
        }
      }
    }
  }

  // ── Runtime Permission Checking ──────────────────────────────────────────

  async hasPermission(params: {
    userId: string;
    jwtRole: string;
    resourceKey: string;
    actionCode: string;
  }): Promise<boolean> {
    const { userId, jwtRole, resourceKey, actionCode } = params;

    // ADMIN bypasses all permission checks
    if (jwtRole === ROLE.ADMIN) {
      return true;
    }

    // Resolve resource and action
    const resource = await this.authResourceRepo.findOne({
      where: { key: resourceKey, isActive: true },
    });
    if (!resource) return false;

    const action = await this.authActionRepo.findOne({
      where: { code: actionCode, isActive: true },
    });
    if (!action) return false;

    // Resolve all effective role codes for this user
    const roleCodes = await this.getEffectiveRoleCodes(userId, jwtRole);
    if (roleCodes.length === 0) return false;

    const roles = await this.authRoleRepo.find({
      where: { code: In(roleCodes), isActive: true },
      select: ['id'],
    });
    if (roles.length === 0) return false;

    const roleIds = roles.map((r) => r.id);

    const count = await this.authRolePermissionRepo.count({
      where: {
        roleId: In(roleIds),
        resourceId: resource.id,
        actionId: action.id,
        allowed: true,
      },
    });

    return count > 0;
  }

  async getEffectiveRoleCodes(
    userId: string,
    jwtRole: string,
  ): Promise<string[]> {
    const codes = new Set<string>();
    codes.add(jwtRole);

    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'propertyId', 'customRoleId'],
    });
    // Property-scoped roles only count inside their own property
    const inUserScope = (role: AuthRole) =>
      !role.propertyId || role.propertyId === user?.propertyId;

    // Load from auth_user_roles junction table
    const userRoles = await this.authUserRoleRepo.find({
      where: { userId, isActive: true },
      relations: ['role'],
    });
    for (const ur of userRoles) {
      if (ur.role && ur.role.isActive && inUserScope(ur.role)) {
        codes.add(ur.role.code);
      }
    }

    // Load custom role assigned directly on user
    if (user?.customRoleId && user.propertyId) {
      const customRole = await this.authRoleRepo.findOne({
        where: {
          code: `custom_${user.customRoleId}`,
          isActive: true,
          propertyId: user.propertyId,
        },
      });
      if (customRole) {
        codes.add(customRole.code);
      }
    }

    return Array.from(codes);
  }

  async getUserPermissionSet(
    userId: string,
    role: string,
  ): Promise<Set<string>> {
    const roleCodes = await this.getEffectiveRoleCodes(userId, role);
    const permissions = await this.getPermissionsForRoles(roleCodes);
    const set = new Set<string>();
    for (const p of permissions) {
      for (const action of p.actions) set.add(`${p.resourceKey}:${action}`);
    }
    return set;
  }

  // ── Guards against privilege escalation inside a property ────────────────

  /** The property owner is the first internal user created for the property (the registrant). */
  async findPropertyOwnerId(
    propertyId: string | null | undefined,
  ): Promise<string | null> {
    if (!propertyId) return null;
    const owner = await this.userRepo.findOne({
      where: { propertyId, role: ROLE.INTERNAL_USER },
      order: { createdAt: 'ASC' },
      select: ['id'],
    });
    return owner?.id ?? null;
  }

  async assertCustomRoleInProperty(customRoleId: string, propertyId: string) {
    const customRole = await this.customRoleRepo.findOne({
      where: { id: customRoleId, propertyId },
    });
    if (!customRole) throw new NotFoundException('Custom role not found');
    return customRole;
  }

  /** Changing someone's role needs the same permission as the role-assignment endpoint. */
  async assertCanAssignRoles(actor: UserPayload) {
    if (actor.role === ROLE.ADMIN) return;
    const allowed = await this.hasPermission({
      userId: actor.id,
      jwtRole: actor.role,
      resourceKey: 'entity.permission',
      actionCode: 'manage',
    });
    if (!allowed) {
      throw new ForbiddenException(
        'Bạn không có quyền thay đổi vai trò của nhân viên (entity.permission:manage)',
      );
    }
  }

  /**
   * Handing someone a role grants them its permissions: outside the system admin and the property
   * owner, the actor must hold every permission of that role (same rule as editing a role).
   */
  async assertCanGrantRole(
    actor: UserPayload,
    propertyId: string,
    customRoleId: string,
  ) {
    if (actor.role === ROLE.ADMIN) return;
    if (actor.id === (await this.findPropertyOwnerId(propertyId))) return;
    const [rolePermissions, held] = await Promise.all([
      this.getPermissionsForRoles([`custom_${customRoleId}`]),
      this.getUserPermissionSet(actor.id, actor.role),
    ]);
    // page.* only shows menu entries (every API is guarded by entity.* permissions), so a manager
    // may hand out e.g. the front-desk role's invoices page without holding it.
    const missing = rolePermissions
      .filter((p) => !p.resourceKey.startsWith('page.'))
      .flatMap((p) => p.actions.map((action) => `${p.resourceKey}:${action}`))
      .filter((key) => !held.has(key));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `Bạn chỉ có thể gán vai trò gồm những quyền mà bạn đang có. Quyền còn thiếu: ${missing.join(', ')}`,
      );
    }
  }

  /**
   * Deleting a role or taking permissions away from it changes every account holding it: outside
   * the system admin and the owner, refuse when the owner holds it or when a holder is someone the
   * actor may not manage.
   */
  private async assertCanAlterRoleHolders(
    actor: UserPayload,
    propertyId: string,
    customRoleId: string,
  ) {
    if (actor.role === ROLE.ADMIN) return;
    const ownerId = await this.findPropertyOwnerId(propertyId);
    if (actor.id === ownerId) return;
    const holders = await this.userRepo.find({
      where: { customRoleId, propertyId },
      select: ['id', 'role', 'propertyId'],
    });
    if (holders.some((holder) => holder.id === ownerId)) {
      throw new ForbiddenException(
        'Vai trò này đang được gán cho chủ khách sạn; chỉ chủ khách sạn hoặc quản trị hệ thống mới có thể xóa hoặc thu hẹp nó',
      );
    }
    for (const holder of holders) {
      if (holder.id !== actor.id) await this.assertCanManageUser(actor, holder);
    }
  }

  /**
   * Sensitive changes (password, role, lock, delete) on another account are only allowed when the
   * target doesn't out-rank the actor: the owner can only be changed by a system admin, and an actor
   * without entity.permission:manage can't touch accounts holding permissions they don't have.
   */
  async assertCanManageUser(
    actor: UserPayload,
    target: { id: string; role: ROLE; propertyId: string | null },
  ) {
    if (actor.role === ROLE.ADMIN || actor.id === target.id) return;

    const ownerId = await this.findPropertyOwnerId(target.propertyId);
    if (target.id === ownerId) {
      throw new ForbiddenException(
        'Không thể thay đổi tài khoản chủ khách sạn',
      );
    }
    if (actor.id === ownerId) return;

    const canManagePermissions = await this.hasPermission({
      userId: actor.id,
      jwtRole: actor.role,
      resourceKey: 'entity.permission',
      actionCode: 'manage',
    });
    if (canManagePermissions) return;

    const [actorPermissions, targetPermissions] = await Promise.all([
      this.getUserPermissionSet(actor.id, actor.role),
      this.getUserPermissionSet(target.id, target.role),
    ]);
    for (const permission of targetPermissions) {
      if (!actorPermissions.has(permission)) {
        throw new ForbiddenException(
          'Bạn không thể thay đổi tài khoản có quyền cao hơn mình',
        );
      }
    }
  }

  async getPermissionsForRoles(roleCodes: string[]) {
    // ADMIN gets full catalog
    if (roleCodes.includes(ROLE.ADMIN)) {
      return HOTEL_PERMISSION_CATALOG.map((r) => ({
        resourceKey: r.key,
        actions: r.defaultActions,
      }));
    }

    const roles = await this.authRoleRepo.find({
      where: { code: In(roleCodes), isActive: true },
    });
    if (roles.length === 0) return [];

    const roleIds = roles.map((r) => r.id);
    const perms = await this.authRolePermissionRepo.find({
      where: { roleId: In(roleIds), allowed: true },
      relations: ['resource', 'action'],
    });

    const map: Record<string, Set<string>> = {};
    for (const p of perms) {
      if (p.resource && p.resource.isActive && p.action && p.action.isActive) {
        if (!map[p.resource.key]) {
          map[p.resource.key] = new Set();
        }
        map[p.resource.key].add(p.action.code);
      }
    }

    return Object.entries(map).map(([resourceKey, actions]) => ({
      resourceKey,
      actions: Array.from(actions),
    }));
  }

  // ── Resource CRUD ──────────────────────────────────────────────────────

  async getAllResources() {
    return this.authResourceRepo.find({ order: { type: 'ASC', key: 'ASC' } });
  }

  async getResource(id: string) {
    const r = await this.authResourceRepo.findOne({ where: { id } });
    if (!r) throw new NotFoundException('Resource not found');
    return r;
  }

  async createResource(dto: { key: string; name: string; type: string }) {
    const existing = await this.authResourceRepo.findOne({
      where: { key: dto.key },
    });
    if (existing) throw new ForbiddenException('Resource key already exists');
    const resource = this.authResourceRepo.create({
      key: dto.key,
      name: dto.name,
      type: dto.type || 'ENTITY',
      channel: 'ADMIN_WEB',
      isLocked: false,
      isActive: true,
    });
    return this.authResourceRepo.save(resource);
  }

  async updateResource(
    id: string,
    dto: { name?: string; type?: string; isActive?: boolean },
  ) {
    const resource = await this.authResourceRepo.findOne({ where: { id } });
    if (!resource) throw new NotFoundException('Resource not found');
    if (resource.isLocked)
      throw new ForbiddenException('Cannot modify a locked system resource');
    Object.assign(resource, dto);
    return this.authResourceRepo.save(resource);
  }

  async deleteResource(id: string) {
    const resource = await this.authResourceRepo.findOne({ where: { id } });
    if (!resource) throw new NotFoundException('Resource not found');
    if (resource.isLocked)
      throw new ForbiddenException('Cannot delete a locked system resource');
    await this.authRolePermissionRepo.delete({ resourceId: id });
    await this.authResourceRepo.remove(resource);
    return { success: true };
  }

  // ── Action CRUD ─────────────────────────────────────────────────────────

  async getAllActions() {
    return this.authActionRepo.find({ order: { code: 'ASC' } });
  }

  async getAction(id: string) {
    const a = await this.authActionRepo.findOne({ where: { id } });
    if (!a) throw new NotFoundException('Action not found');
    return a;
  }

  async createAction(dto: { code: string; name: string }) {
    const existing = await this.authActionRepo.findOne({
      where: { code: dto.code },
    });
    if (existing) throw new ForbiddenException('Action code already exists');
    const action = this.authActionRepo.create({
      code: dto.code,
      name: dto.name,
      isSystem: false,
      isActive: true,
    });
    return this.authActionRepo.save(action);
  }

  async updateAction(id: string, dto: { name?: string; isActive?: boolean }) {
    const action = await this.authActionRepo.findOne({ where: { id } });
    if (!action) throw new NotFoundException('Action not found');
    if (action.isSystem)
      throw new ForbiddenException('Cannot modify a system action');
    Object.assign(action, dto);
    return this.authActionRepo.save(action);
  }

  async deleteAction(id: string) {
    const action = await this.authActionRepo.findOne({ where: { id } });
    if (!action) throw new NotFoundException('Action not found');
    if (action.isSystem)
      throw new ForbiddenException('Cannot delete a system action');
    await this.authRolePermissionRepo.delete({ actionId: id });
    await this.authActionRepo.remove(action);
    return { success: true };
  }

  // ── Full Permission Matrix ──────────────────────────────────────────────

  async getAllRoles() {
    const roles = await this.authRoleRepo.find({
      where: { isActive: true },
      order: { isSystem: 'DESC', code: 'ASC' },
    });
    return roles;
  }

  async getFullPermissionMatrix() {
    const [roles, resources, actions] = await Promise.all([
      this.authRoleRepo.find({
        where: { isActive: true },
        order: { isSystem: 'DESC', code: 'ASC' },
      }),
      this.authResourceRepo.find({
        where: { isActive: true },
        order: { type: 'ASC', key: 'ASC' },
      }),
      this.authActionRepo.find({
        where: { isActive: true },
        order: { code: 'ASC' },
      }),
    ]);

    const allPerms = await this.authRolePermissionRepo.find({
      where: { allowed: true },
      relations: ['resource', 'action'],
    });

    // Build matrix: { roleId: { resourceId: [actionId, ...] } }
    const matrix: Record<string, Record<string, string[]>> = {};
    for (const p of allPerms) {
      if (!matrix[p.roleId]) matrix[p.roleId] = {};
      if (!matrix[p.roleId][p.resourceId]) matrix[p.roleId][p.resourceId] = [];
      matrix[p.roleId][p.resourceId].push(p.actionId);
    }

    return { roles, resources, actions, matrix };
  }

  async updateRolePermission(
    roleId: string,
    resourceId: string,
    actionIds: string[],
  ) {
    const role = await this.authRoleRepo.findOne({ where: { id: roleId } });
    if (!role) throw new NotFoundException('Role not found');

    // Delete existing permissions for this role+resource
    await this.authRolePermissionRepo.delete({ roleId, resourceId });

    // Insert new allowed actions
    const toSave: AuthRolePermission[] = [];
    for (const actionId of actionIds) {
      const action = await this.authActionRepo.findOne({
        where: { id: actionId, isActive: true },
      });
      if (!action) continue;
      toSave.push(
        this.authRolePermissionRepo.create({
          roleId,
          resourceId,
          actionId,
          allowed: true,
        }),
      );
    }
    if (toSave.length > 0) {
      await this.authRolePermissionRepo.save(toSave);
    }

    return { success: true, roleId, resourceId, actionIds };
  }

  async bulkUpdateRolePermissions(
    roleId: string,
    permissions: { resourceId: string; actionIds: string[] }[],
  ) {
    const role = await this.authRoleRepo.findOne({ where: { id: roleId } });
    if (!role) throw new NotFoundException('Role not found');

    // Clear all existing permissions for this role
    await this.authRolePermissionRepo.delete({ roleId });

    const toSave: AuthRolePermission[] = [];
    for (const perm of permissions) {
      for (const actionId of perm.actionIds) {
        const action = await this.authActionRepo.findOne({
          where: { id: actionId, isActive: true },
        });
        if (!action) continue;
        toSave.push(
          this.authRolePermissionRepo.create({
            roleId,
            resourceId: perm.resourceId,
            actionId,
            allowed: true,
          }),
        );
      }
    }
    if (toSave.length > 0) {
      await this.authRolePermissionRepo.save(toSave);
    }

    return { success: true };
  }

  // ── Custom Role CRUD ──────────────────────────────────────────────────────

  async getCustomRoles(propertyId: string): Promise<any[]> {
    const roles = await this.customRoleRepo.find({
      where: { propertyId },
      order: { createdAt: 'ASC' },
    });
    const result: any[] = [];
    for (const r of roles) {
      const modules = await this.getModulesForCustomRole(`custom_${r.id}`);
      result.push({
        ...r,
        baseRole: ROLE.INTERNAL_USER,
        modules,
      });
    }
    return result;
  }

  /**
   * Create a custom role and grant it fine-grained permissions.
   * Supports both explicit permissions array and modules-to-permissions mapping.
   */
  async createCustomRole(
    propertyId: string,
    name: string,
    description: string | null,
    permissionsOrModules:
      | { resourceKey: string; actions: string[] }[]
      | string[],
    actor?: UserPayload,
  ) {
    let permissions: { resourceKey: string; actions: string[] }[] = [];
    let modules: string[] = [];

    if (
      permissionsOrModules.length > 0 &&
      typeof permissionsOrModules[0] === 'string'
    ) {
      modules = permissionsOrModules as string[];
      permissions = this.mapModulesToPermissions(modules);
      if (actor)
        permissions = await this.clipToGrantablePermissions(
          actor,
          propertyId,
          permissions,
        );
    } else {
      permissions = permissionsOrModules as {
        resourceKey: string;
        actions: string[];
      }[];
      // Derive modules for response
      modules = permissions
        .filter(
          (p) =>
            p.resourceKey.startsWith('page.') &&
            p.resourceKey !== 'page.dashboard' &&
            p.actions.includes('view'),
        )
        .map((p) => p.resourceKey.replace('page.', ''));
    }

    // Internal callers (property registration, seeds) pass no actor
    if (actor)
      await this.assertCanSetRolePermissions(actor, propertyId, permissions);

    const customRole = this.customRoleRepo.create({
      propertyId,
      name,
      description: description ?? null,
    });
    const saved = await this.customRoleRepo.save(customRole);

    // Create an AuthRole entry so it participates in permission checks
    const roleCode = `custom_${saved.id}`;
    const authRole = this.authRoleRepo.create({
      code: roleCode,
      name,
      propertyId,
      isSystem: false,
      isActive: true,
    });
    await this.authRoleRepo.save(authRole);

    // Seed permissions for this custom role
    await this.setRolePermissions(roleCode, permissions);

    return { ...saved, baseRole: ROLE.INTERNAL_USER, modules, roleCode };
  }

  async updateCustomRole(
    id: string,
    propertyId: string,
    data: {
      name?: string;
      description?: string | null;
      permissions?: { resourceKey: string; actions: string[] }[];
      modules?: string[];
    },
    actor?: UserPayload,
  ) {
    const customRole = await this.customRoleRepo.findOne({
      where: { id, propertyId },
    });
    if (!customRole) throw new NotFoundException('Custom role not found');

    let nextPermissions =
      data.modules !== undefined
        ? this.mapModulesToPermissions(data.modules)
        : data.permissions;
    if (actor && data.modules !== undefined && nextPermissions) {
      nextPermissions = await this.clipToGrantablePermissions(
        actor,
        propertyId,
        nextPermissions,
        id,
      );
    }
    if (actor && nextPermissions !== undefined) {
      await this.assertCanSetRolePermissions(
        actor,
        propertyId,
        nextPermissions,
        id,
      );
    }

    if (data.name !== undefined) customRole.name = data.name;
    if (data.description !== undefined)
      customRole.description = data.description ?? null;
    const saved = await this.customRoleRepo.save(customRole);

    const roleCode = `custom_${id}`;
    const authRole = await this.authRoleRepo.findOne({
      where: { code: roleCode },
    });
    if (authRole) {
      if (data.name !== undefined) authRole.name = data.name;
      await this.authRoleRepo.save(authRole);
    }

    if (nextPermissions !== undefined) {
      await this.setRolePermissions(roleCode, nextPermissions);
    }

    const modules =
      data.modules ?? (await this.getModulesForCustomRole(roleCode));
    return { ...saved, baseRole: ROLE.INTERNAL_USER, modules };
  }

  async deleteCustomRole(id: string, propertyId: string, actor?: UserPayload) {
    const customRole = await this.customRoleRepo.findOne({
      where: { id, propertyId },
    });
    if (!customRole) throw new NotFoundException('Custom role not found');
    // Internal callers (property cleanup) pass no actor
    if (actor) await this.assertCanAlterRoleHolders(actor, propertyId, id);

    // Unassign from any users
    await this.userRepo.update(
      { customRoleId: id, propertyId },
      { customRoleId: null },
    );
    await this.customRoleRepo.delete(id);

    // Delete AuthRole (cascades to auth_role_permissions)
    const roleCode = `custom_${id}`;
    await this.authRoleRepo.delete({ code: roleCode });

    return { success: true };
  }

  /**
   * Get the fine-grained permissions granted to a custom role.
   */
  async getCustomRolePermissions(id: string, propertyId: string) {
    const customRole = await this.customRoleRepo.findOne({
      where: { id, propertyId },
    });
    if (!customRole) throw new NotFoundException('Custom role not found');

    const roleCode = `custom_${id}`;
    return this.getPermissionsForRoles([roleCode]);
  }

  /**
   * A system admin or the property owner may set any permissions. Anyone else may only grant
   * permissions they currently hold, and may not change the permissions of their own role.
   */
  private async assertCanSetRolePermissions(
    actor: UserPayload,
    propertyId: string,
    nextPermissions: { resourceKey: string; actions: string[] }[],
    existingRoleId?: string,
  ) {
    if (actor.role === ROLE.ADMIN) return;
    if (actor.id === (await this.findPropertyOwnerId(propertyId))) return;

    const next = await this.resolveEffectivePermissionKeys(nextPermissions);
    const current = new Set<string>();
    if (existingRoleId) {
      for (const p of await this.getPermissionsForRoles([
        `custom_${existingRoleId}`,
      ])) {
        for (const action of p.actions)
          current.add(`${p.resourceKey}:${action}`);
      }
    }
    const added = [...next].filter((key) => !current.has(key));
    const removed = [...current].filter((key) => !next.has(key));
    // The UI resends the full module list on every save: unchanged permissions aren't an edit
    if (added.length === 0 && removed.length === 0) return;
    if (existingRoleId && removed.length > 0) {
      await this.assertCanAlterRoleHolders(actor, propertyId, existingRoleId);
    }

    if (existingRoleId) {
      const self = await this.userRepo.findOne({
        where: { id: actor.id },
        select: ['id', 'customRoleId'],
      });
      if (self?.customRoleId === existingRoleId) {
        throw new ForbiddenException(
          'Bạn không thể sửa quyền của vai trò đang được gán cho chính mình',
        );
      }
    }

    const held = await this.getUserPermissionSet(actor.id, actor.role);
    const missing = added.filter((key) => !held.has(key));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `Bạn chỉ có thể cấp những quyền mà bạn đang có. Quyền còn thiếu: ${missing.join(', ')}`,
      );
    }
  }

  /**
   * A module grants every action on its resources (export included). For restricted actors, keep
   * only actions they hold themselves (or that the role already had), so picking a module grants
   * "as much as I can" instead of failing; explicit permission lists are still checked strictly.
   */
  private async clipToGrantablePermissions(
    actor: UserPayload,
    propertyId: string,
    permissions: { resourceKey: string; actions: string[] }[],
    existingRoleId?: string,
  ): Promise<{ resourceKey: string; actions: string[] }[]> {
    if (actor.role === ROLE.ADMIN) return permissions;
    if (actor.id === (await this.findPropertyOwnerId(propertyId)))
      return permissions;

    const grantable = new Set(
      await this.getUserPermissionSet(actor.id, actor.role),
    );
    if (existingRoleId) {
      for (const p of await this.getPermissionsForRoles([
        `custom_${existingRoleId}`,
      ])) {
        for (const action of p.actions)
          grantable.add(`${p.resourceKey}:${action}`);
      }
    }
    return permissions
      .map((p) => ({
        resourceKey: p.resourceKey,
        actions: p.actions.filter((action) =>
          grantable.has(`${p.resourceKey}:${action}`),
        ),
      }))
      .filter((p) => p.actions.length > 0);
  }

  /** resource:action keys that would actually take effect (unknown/inactive entries are ignored). */
  private async resolveEffectivePermissionKeys(
    permissions: { resourceKey: string; actions: string[] }[],
  ): Promise<Set<string>> {
    const keys = new Set<string>();
    const resourceKeys = [...new Set(permissions.map((p) => p.resourceKey))];
    if (resourceKeys.length === 0) return keys;

    const [resources, actions] = await Promise.all([
      this.authResourceRepo.find({
        where: { key: In(resourceKeys), isActive: true },
        select: ['id', 'key'],
      }),
      this.authActionRepo.find({
        where: { isActive: true },
        select: ['id', 'code'],
      }),
    ]);
    const knownResources = new Set(resources.map((r) => r.key));
    const knownActions = new Set(actions.map((a) => a.code));
    for (const p of permissions) {
      if (!knownResources.has(p.resourceKey)) continue;
      for (const action of p.actions) {
        if (knownActions.has(action)) keys.add(`${p.resourceKey}:${action}`);
      }
    }
    return keys;
  }

  // ── Module to Permission Translation Helpers ─────────────────────────────

  private mapModulesToPermissions(
    modules: string[],
  ): { resourceKey: string; actions: string[] }[] {
    const entityMap: Record<string, string> = {
      calendar: 'calendar',
      bookings: 'booking',
      tasks: 'task',
      channel_manager: 'channel_manager',
      finance: 'finance',
      reports: 'report',
      services: 'service',
      minibar: 'minibar',
      laundry: 'laundry',
      inventory: 'inventory',
      rentals: 'rental',
      rooms: 'room',
      customers: 'customer',
      website: 'website',
      invoices: 'invoice',
      e_invoices: 'e_invoice',
      users: 'user',
      permissions: 'permission',
    };

    // What the booking screens need from other modules: the service catalog for bill lines and
    // "request cleaning" tasks on the calendar.
    const supporting: Record<string, Record<string, string[]>> = {
      calendar: {
        'entity.service': ['view'],
        'entity.task': ['view', 'create'],
      },
      bookings: { 'entity.service': ['view'] },
    };

    const grants = new Map<string, Set<string>>();
    const grant = (resourceKey: string, actions: string[]) => {
      const set = grants.get(resourceKey) ?? new Set<string>();
      actions.forEach((action) => set.add(action));
      grants.set(resourceKey, set);
    };
    grant('page.dashboard', ['view']);

    for (const m of modules) {
      grant(`page.${m}`, ['view']);
      const entityKey = entityMap[m] || m;
      grant(`entity.${entityKey}`, [
        'view',
        'create',
        'update',
        'delete',
        'manage',
        'export',
      ]);
      for (const [resourceKey, actions] of Object.entries(supporting[m] ?? {}))
        grant(resourceKey, actions);
    }
    return [...grants].map(([resourceKey, actions]) => ({
      resourceKey,
      actions: [...actions],
    }));
  }

  private async getModulesForCustomRole(roleCode: string): Promise<string[]> {
    const permissions = await this.getPermissionsForRoles([roleCode]);
    return permissions
      .filter(
        (p) =>
          p.resourceKey.startsWith('page.') &&
          p.resourceKey !== 'page.dashboard' &&
          p.actions.includes('view'),
      )
      .map((p) => p.resourceKey.replace('page.', ''));
  }

  // ── Internal helpers ──────────────────────────────────────────────────────

  /**
   * Completely replace the permission set for a given role code.
   */
  private async setRolePermissions(
    roleCode: string,
    permissions: { resourceKey: string; actions: string[] }[],
  ) {
    const role = await this.authRoleRepo.findOne({ where: { code: roleCode } });
    if (!role) return;

    // Clear existing permissions for this role
    await this.authRolePermissionRepo.delete({ roleId: role.id });

    const toSave: AuthRolePermission[] = [];
    for (const perm of permissions) {
      const resource = await this.authResourceRepo.findOne({
        where: { key: perm.resourceKey },
      });
      if (!resource) continue;

      for (const actCode of perm.actions) {
        const action = await this.authActionRepo.findOne({
          where: { code: actCode },
        });
        if (!action) continue;

        toSave.push(
          this.authRolePermissionRepo.create({
            roleId: role.id,
            resourceId: resource.id,
            actionId: action.id,
            allowed: true,
          }),
        );
      }
    }

    if (toSave.length > 0) {
      await this.authRolePermissionRepo.save(toSave);
    }
  }

  /**
   * Assign a custom role to a user (sets customRoleId on User entity).
   */
  async assignCustomRoleToUser(
    actor: UserPayload,
    userId: string,
    customRoleId: string | null,
    propertyId: string,
  ) {
    const target = await this.userRepo.findOne({
      where: { id: userId, propertyId, role: ROLE.INTERNAL_USER },
      select: ['id', 'role', 'propertyId', 'customRoleId'],
    });
    if (!target) throw new NotFoundException('User not found');
    if (target.id === actor.id) {
      throw new ForbiddenException(
        'Bạn không thể tự thay đổi vai trò của mình',
      );
    }
    if (customRoleId !== null) {
      await this.assertCustomRoleInProperty(customRoleId, propertyId);
    }
    await this.assertCanAssignRoles(actor);
    await this.assertCanManageUser(actor, target);
    if (customRoleId !== null) {
      await this.assertCanGrantRole(actor, propertyId, customRoleId);
    }
    await this.userRepo.update({ id: userId, propertyId }, { customRoleId });
    return { success: true };
  }

  async seedDefaultRolesForProperty(propertyId: string): Promise<string> {
    const roles = [
      {
        name: 'Quản lý',
        description: 'Toàn quyền quản lý khách sạn',
        permissions: [
          { resourceKey: 'page.dashboard', actions: ['view'] },
          { resourceKey: 'page.calendar', actions: ['view'] },
          { resourceKey: 'page.bookings', actions: ['view'] },
          { resourceKey: 'page.finance', actions: ['view'] },
          { resourceKey: 'page.reports', actions: ['view'] },
          { resourceKey: 'page.tasks', actions: ['view'] },
          { resourceKey: 'page.services', actions: ['view'] },
          { resourceKey: 'page.minibar', actions: ['view'] },
          { resourceKey: 'page.laundry', actions: ['view'] },
          { resourceKey: 'page.inventory', actions: ['view'] },
          { resourceKey: 'page.rooms', actions: ['view'] },
          { resourceKey: 'page.customers', actions: ['view'] },
          { resourceKey: 'page.users', actions: ['view'] },
          { resourceKey: 'page.permissions', actions: ['view'] },
          {
            resourceKey: 'entity.booking',
            actions: ['view', 'create', 'update', 'delete', 'manage'],
          },
          {
            resourceKey: 'entity.finance',
            actions: ['view', 'create', 'update', 'delete', 'export'],
          },
          { resourceKey: 'entity.report', actions: ['view', 'export'] },
          {
            resourceKey: 'entity.task',
            actions: ['view', 'create', 'update', 'delete', 'manage'],
          },
          {
            resourceKey: 'entity.service',
            actions: ['view', 'create', 'update', 'delete'],
          },
          {
            resourceKey: 'entity.room',
            actions: ['view', 'create', 'update', 'delete', 'manage'],
          },
          {
            resourceKey: 'entity.customer',
            actions: ['view', 'create', 'update', 'delete', 'export'],
          },
          {
            resourceKey: 'entity.user',
            actions: ['view', 'create', 'update', 'delete', 'manage'],
          },
          {
            resourceKey: 'entity.permission',
            actions: ['view', 'create', 'update', 'delete', 'manage'],
          },
          {
            resourceKey: 'entity.invoice',
            actions: ['view', 'create', 'update', 'delete'],
          },
          {
            resourceKey: 'entity.inventory',
            actions: ['view', 'create', 'update', 'delete'],
          },
          {
            resourceKey: 'entity.laundry',
            actions: ['view', 'create', 'update', 'delete'],
          },
          {
            resourceKey: 'entity.minibar',
            actions: ['view', 'create', 'update', 'delete'],
          },
        ],
      },
      {
        name: 'Lễ tân',
        description: 'Quản lý đặt phòng, khách hàng, hóa đơn',
        permissions: [
          { resourceKey: 'page.dashboard', actions: ['view'] },
          { resourceKey: 'page.calendar', actions: ['view'] },
          { resourceKey: 'page.bookings', actions: ['view'] },
          { resourceKey: 'page.customers', actions: ['view'] },
          { resourceKey: 'page.invoices', actions: ['view'] },
          {
            resourceKey: 'entity.booking',
            actions: ['view', 'create', 'update'],
          },
          {
            resourceKey: 'entity.customer',
            actions: ['view', 'create', 'update'],
          },
          {
            resourceKey: 'entity.invoice',
            actions: ['view', 'create', 'update'],
          },
          // Calendar: service catalog for bill lines, "request cleaning" tasks
          { resourceKey: 'entity.service', actions: ['view'] },
          { resourceKey: 'entity.task', actions: ['view', 'create'] },
        ],
      },
      {
        name: 'Buồng phòng',
        description: 'Xem và cập nhật nhiệm vụ dọn phòng',
        permissions: [
          { resourceKey: 'page.dashboard', actions: ['view'] },
          { resourceKey: 'page.tasks', actions: ['view'] },
          { resourceKey: 'entity.task', actions: ['view', 'update'] },
        ],
      },
      {
        name: 'Kỹ thuật',
        description: 'Xem và cập nhật nhiệm vụ bảo trì',
        permissions: [
          { resourceKey: 'page.dashboard', actions: ['view'] },
          { resourceKey: 'page.tasks', actions: ['view'] },
          { resourceKey: 'entity.task', actions: ['view', 'update'] },
        ],
      },
      {
        name: 'Giặt ủi',
        description: 'Quản lý dịch vụ giặt ủi',
        permissions: [
          { resourceKey: 'page.dashboard', actions: ['view'] },
          { resourceKey: 'page.laundry', actions: ['view'] },
          {
            resourceKey: 'entity.laundry',
            actions: ['view', 'create', 'update'],
          },
        ],
      },
      {
        name: 'Kho',
        description: 'Quản lý kho hàng vật tư',
        permissions: [
          { resourceKey: 'page.dashboard', actions: ['view'] },
          { resourceKey: 'page.inventory', actions: ['view'] },
          {
            resourceKey: 'entity.inventory',
            actions: ['view', 'create', 'update'],
          },
        ],
      },
    ];

    let managerRoleId = '';
    for (const r of roles) {
      const existing = await this.customRoleRepo.findOne({
        where: { propertyId, name: r.name },
      });
      if (existing) {
        if (r.name === 'Quản lý') managerRoleId = existing.id;
        continue;
      }
      const created = await this.createCustomRole(
        propertyId,
        r.name,
        r.description,
        r.permissions,
      );
      if (r.name === 'Quản lý') {
        managerRoleId = created.id;
      }
    }
    return managerRoleId;
  }
}
