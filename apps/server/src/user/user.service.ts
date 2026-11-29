import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { CreateInternalUserDto } from './dto/create-internal-user.dto';
import { UpdateInternalUserDto } from './dto/update-internal-user.dto';
import { CreateUserAddressDto } from './dto/create-user-address.dto';
import { UpdateUserAddressDto } from './dto/update-user-address.dto';
import { User } from './entities/user.entity';
import { UserAddress } from './entities/user-address.entity';
import { UserPasswordHistory } from './entities/user-password-history.entity';
import { AuditLogService } from '../audit-log/audit-log.service';
import { PermissionService } from '../permission/permission.service';
import { UserPayload } from '../common/interfaces/request-with-user.interface';
import { ROLE } from './enum/role';
import {
  LOCK_REASON,
  LOGIN_LOCK_MS,
  MAX_FAILED_LOGINS,
  lockedState,
  revokedSessionsState,
  unlockedState,
} from './user-lock';
import { sessionCacheKey } from '../auth/session-user';
import * as bcrypt from 'bcrypt';

// Excluded from default selects (select: false); only auth code paths load them explicitly
const SECRET_COLUMNS = [
  'user.password',
  'user.hashedRefreshToken',
  'user.twoFactorSecret',
];

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User) public readonly repo: Repository<User>,
    @InjectRepository(UserAddress)
    private readonly addressRepo: Repository<UserAddress>,
    @InjectRepository(UserPasswordHistory)
    private readonly passwordHistoryRepo: Repository<UserPasswordHistory>,
    private readonly auditLogService: AuditLogService,
    private readonly permissionService: PermissionService,
    @Optional() @Inject(CACHE_MANAGER) private readonly cache?: Cache,
  ) {}

  /** Drops JwtStrategy's cached session state so a lock / revocation applies on the next request. */
  async evictSessionCache(userId: string) {
    await this.cache?.del(sessionCacheKey(userId));
  }

  /** Ends every existing session of the user: refresh token revoked, older access tokens rejected. */
  async revokeSessions(userId: string) {
    await this.repo.update(userId, revokedSessionsState());
    await this.evictSessionCache(userId);
  }

  // ── Admin-level user management (ADMIN role only) ─────────────────────────

  /**
   * Create a user — for admin use only. Role defaults to CUSTOMER unless
   * the caller explicitly sets it (admin bypass enforced at controller level).
   */
  async create(dto: CreateUserDto, assignedRole: ROLE = ROLE.CUSTOMER) {
    if (dto.phone) {
      const existing = await this.repo.findOne({ where: { phone: dto.phone } });
      if (existing) throw new ConflictException('Phone already registered');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = this.repo.create({
      ...(dto.username ? { username: dto.username } : {}),
      ...(dto.phone ? { phone: dto.phone } : {}),
      name: dto.name,
      password: passwordHash,
      role: assignedRole,
      propertyId: dto.propertyId ?? null,
      customRoleId: dto.customRoleId ?? null,
      ...(dto.isLocked !== undefined ? { isLocked: dto.isLocked } : {}),
    });
    const saved = await this.repo.save(user);
    await this.addToPasswordHistory(saved.id, passwordHash);
    return this.stripSensitive(saved);
  }

  async findAll() {
    const users = await this.repo.find();
    return users.map((u) => this.stripSensitive(u));
  }

  async findOne(id: string) {
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return this.stripSensitive(user);
  }

  /** Includes password / refresh-token hash / 2FA secret — never return the result to clients. */
  async findOneWithSecrets(id: string) {
    return this.repo
      .createQueryBuilder('user')
      .addSelect(SECRET_COLUMNS)
      .where('user.id = :id', { id })
      .getOne();
  }

  async findByPhone(phone: string) {
    return this.repo.findOne({ where: { phone } });
  }

  async findByEmail(email: string) {
    return this.repo.findOne({ where: { email } });
  }

  async findByGoogleId(googleId: string) {
    return this.repo.findOne({ where: { googleId } });
  }

  async findByUsernameAndProperty(username: string, propertyId: string) {
    return this.repo.findOne({ where: { username, propertyId } });
  }

  /** Hotel user lookup for login (includes secrets). */
  async findForLogin(username: string, propertyId: string) {
    return this.repo
      .createQueryBuilder('user')
      .addSelect(SECRET_COLUMNS)
      .where('user.username = :username', { username })
      .andWhere('user.propertyId = :propertyId', { propertyId })
      .getOne();
  }

  /** System admin lookup for login (includes secrets). */
  async findAdminForLogin(username: string) {
    return this.repo
      .createQueryBuilder('user')
      .addSelect(SECRET_COLUMNS)
      .where('user.username = :username', { username })
      .andWhere('user.role = :role', { role: ROLE.ADMIN })
      .orderBy('user.createdAt', 'ASC')
      .getOne();
  }

  async update(id: string, dto: UpdateUserDto) {
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    if (dto.name) user.name = dto.name;
    const saved = await this.repo.save(user);
    return this.stripSensitive(saved);
  }

  async remove(id: string) {
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    await this.repo.delete(id);
    await this.evictSessionCache(id);
    return { success: true };
  }

  // ── Internal user (staff) management scoped to a property ────────────────

  async findInternalUsersByProperty(propertyId: string) {
    const users = await this.repo.find({
      where: { propertyId, role: ROLE.INTERNAL_USER },
      order: { createdAt: 'ASC' },
    });
    return users.map((u) => this.stripSensitive(u));
  }

  async createInternalUser(
    actor: UserPayload,
    propertyId: string,
    dto: CreateInternalUserDto,
  ) {
    if (dto.customRoleId) {
      await this.permissionService.assertCanAssignRoles(actor);
      await this.permissionService.assertCustomRoleInProperty(
        dto.customRoleId,
        propertyId,
      );
      await this.permissionService.assertCanGrantRole(
        actor,
        propertyId,
        dto.customRoleId,
      );
    }

    // Check username uniqueness within property
    const existingUsername = await this.repo.findOne({
      where: { username: dto.username, propertyId },
    });
    if (existingUsername)
      throw new ConflictException(
        'Tên đăng nhập đã tồn tại trong property này',
      );

    if (dto.phone) {
      const existingPhone = await this.repo.findOne({
        where: { phone: dto.phone },
      });
      if (existingPhone)
        throw new ConflictException('Số điện thoại đã được đăng ký');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = this.repo.create({
      username: dto.username,
      name: dto.name,
      password: passwordHash,
      role: ROLE.INTERNAL_USER,
      propertyId,
      customRoleId: dto.customRoleId ?? null,
      ...(dto.phone ? { phone: dto.phone } : {}),
    });
    const saved = await this.repo.save(user);
    await this.addToPasswordHistory(saved.id, passwordHash);
    return this.stripSensitive(saved);
  }

  async updateInternalUser(
    actor: UserPayload,
    userId: string,
    propertyId: string,
    dto: UpdateInternalUserDto,
  ) {
    const user = await this.repo.findOne({
      where: { id: userId, propertyId, role: ROLE.INTERNAL_USER },
    });
    if (!user) throw new NotFoundException('Không tìm thấy nhân viên');

    const isSelf = actor.id === user.id;
    // The UI always resends customRoleId, so only an actual change counts as a role change
    const nextRoleId =
      dto.customRoleId === undefined ? undefined : dto.customRoleId || null;
    const roleChanged =
      nextRoleId !== undefined && nextRoleId !== (user.customRoleId ?? null);

    if (roleChanged) {
      if (isSelf)
        throw new ForbiddenException(
          'Bạn không thể tự thay đổi vai trò của mình',
        );
      await this.permissionService.assertCanAssignRoles(actor);
      if (nextRoleId)
        await this.permissionService.assertCustomRoleInProperty(
          nextRoleId,
          propertyId,
        );
    }
    if (dto.newPassword && isSelf) {
      throw new ForbiddenException(
        'Hãy đổi mật khẩu của chính bạn trong trang tài khoản',
      );
    }
    if (roleChanged || dto.newPassword) {
      await this.permissionService.assertCanManageUser(actor, user);
    }
    if (roleChanged && nextRoleId) {
      await this.permissionService.assertCanGrantRole(
        actor,
        propertyId,
        nextRoleId,
      );
    }

    if (dto.phone && dto.phone !== user.phone) {
      const existingPhone = await this.repo.findOne({
        where: { phone: dto.phone },
        select: ['id'],
      });
      if (existingPhone && existingPhone.id !== user.id) {
        throw new ConflictException('Số điện thoại đã được đăng ký');
      }
    }

    if (dto.name) user.name = dto.name;
    if (dto.phone) user.phone = dto.phone;
    if (roleChanged) user.customRoleId = nextRoleId ?? null;
    const saved = await this.repo.save(user);

    if (dto.newPassword) {
      const passwordHash = await bcrypt.hash(dto.newPassword, 10);
      // A reset password also ends the target's existing sessions
      await this.repo.update(userId, {
        password: passwordHash,
        ...revokedSessionsState(),
      });
      await this.evictSessionCache(userId);
      await this.addToPasswordHistory(userId, passwordHash);
    }

    return this.stripSensitive(saved);
  }

  async removeInternalUser(
    actor: UserPayload,
    userId: string,
    propertyId: string,
  ) {
    const user = await this.repo.findOne({
      where: { id: userId, propertyId, role: ROLE.INTERNAL_USER },
    });
    if (!user) throw new NotFoundException('Không tìm thấy nhân viên');
    if (actor.id === user.id)
      throw new ForbiddenException(
        'Bạn không thể xóa tài khoản của chính mình',
      );
    await this.permissionService.assertCanManageUser(actor, user);
    await this.repo.delete(userId);
    // The cached session state would otherwise keep a deleted account's token valid for a while
    await this.evictSessionCache(userId);
    return { success: true };
  }

  async toggleInternalUserLock(
    actor: UserPayload,
    userId: string,
    propertyId: string,
  ) {
    const user = await this.repo.findOne({
      where: { id: userId, propertyId, role: ROLE.INTERNAL_USER },
    });
    if (!user) throw new NotFoundException('Không tìm thấy nhân viên');
    if (actor.id === user.id)
      throw new ForbiddenException('Bạn không thể tự khóa tài khoản của mình');
    await this.permissionService.assertCanManageUser(actor, user);

    if (user.isLocked) {
      // Locks placed by the platform (suspension, admin) can only be lifted by a system admin
      const platformLock =
        !!user.lockReason && user.lockReason !== LOCK_REASON.MANUAL;
      if (actor.role !== ROLE.ADMIN && platformLock) {
        throw new ForbiddenException(
          'Tài khoản này bị khóa bởi quản trị hệ thống',
        );
      }
      await this.repo.update(user.id, unlockedState());
      return { isLocked: false };
    }
    await this.repo.update(user.id, lockedState(LOCK_REASON.MANUAL));
    await this.evictSessionCache(user.id);
    return { isLocked: true };
  }

  // ── Auth helpers ──────────────────────────────────────────────────────────

  async createOrUpdateGoogleUser(googleProfile: {
    googleId: string;
    email: string;
    emailVerified: boolean;
    firstName: string;
    lastName: string;
    picture?: string;
  }) {
    let user = await this.findByGoogleId(googleProfile.googleId);
    // Only link an existing account by email when Google has verified that address
    if (!user && googleProfile.email && googleProfile.emailVerified) {
      user = await this.findByEmail(googleProfile.email);
    }

    const fullName =
      `${googleProfile.firstName || ''} ${googleProfile.lastName || ''}`.trim();

    if (user) {
      user.googleId = googleProfile.googleId;
      user.email = googleProfile.email;
      user.picture = googleProfile.picture || user.picture;
      if (!user.name || user.name.length === 0) {
        user.name = fullName;
      }
      return await this.repo.save(user);
    } else {
      const newUser = this.repo.create({
        googleId: googleProfile.googleId,
        email: googleProfile.email,
        name: fullName || 'Google User',
        picture: googleProfile.picture,
        role: ROLE.CUSTOMER,
      });
      return await this.repo.save(newUser);
    }
  }

  async setHashedRefreshToken(userId: string, hash: string | null) {
    await this.repo.update(userId, { hashedRefreshToken: hash });
  }

  /**
   * Compare-and-set of the refresh token hash: only replaces `expected`, so a refresh that raced
   * with a logout / revocation (which cleared or replaced the hash) can't resurrect the session.
   */
  async rotateRefreshToken(
    userId: string,
    expected: string,
    next: string,
  ): Promise<boolean> {
    const result = await this.repo.update(
      { id: userId, hashedRefreshToken: expected },
      { hashedRefreshToken: next },
    );
    return (result.affected ?? 0) > 0;
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.findOneWithSecrets(userId);
    if (!user) throw new NotFoundException('User not found');
    if (!user.password)
      throw new ForbiddenException(
        'User registered with Google cannot change password',
      );

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );
    if (!isPasswordValid)
      throw new ForbiddenException('Current password is incorrect');

    // Check password history (last 3)
    const histories = await this.passwordHistoryRepo.find({
      where: { user: { id: userId } },
      order: { createdAt: 'DESC' },
      take: 3,
      select: { id: true, passwordHash: true, createdAt: true },
    });

    for (const history of histories) {
      const matchesOld = await bcrypt.compare(
        newPassword,
        history.passwordHash,
      );
      if (matchesOld) {
        throw new ConflictException(
          'New password cannot match any of the last 3 used passwords',
        );
      }
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 10);
    // A changed password ends every session, including ones a thief may hold (and this one)
    await this.repo.update(userId, {
      password: newPasswordHash,
      ...revokedSessionsState(),
    });
    await this.evictSessionCache(userId);
    await this.addToPasswordHistory(userId, newPasswordHash);

    return { message: 'Password changed successfully' };
  }

  /** Counts a failed login; MAX_FAILED_LOGINS in a row lock the account temporarily (not isLocked). */
  async handleFailedLogin(userId: string) {
    await this.repo.increment({ id: userId }, 'failCount', 1);
    const user = await this.repo.findOne({
      where: { id: userId },
      select: ['id', 'failCount'],
    });
    if (!user || user.failCount < MAX_FAILED_LOGINS) return;

    const lockedUntil = new Date(Date.now() + LOGIN_LOCK_MS);
    await this.repo.update(userId, { failCount: 0, lockedUntil });
    await this.logAction(userId, 'LOCK_ACCOUNT', undefined, {
      reason: `Exceeded ${MAX_FAILED_LOGINS} failed login attempts`,
      lockedUntil: lockedUntil.toISOString(),
    });
  }

  async resetFailedLogin(userId: string) {
    await this.repo.update(userId, { failCount: 0, lockedUntil: null });
  }

  /**
   * Accounts auto-locked by the old permanent lockout have isLocked=true, no lockReason and a high
   * failCount. Convert them to the temporary lock so they recover on their own.
   */
  async releaseLegacyAutoLock(user: User) {
    if (!user.isLocked || user.lockReason || user.failCount < MAX_FAILED_LOGINS)
      return;
    const lockedUntil = user.lockedAt
      ? new Date(new Date(user.lockedAt).getTime() + LOGIN_LOCK_MS)
      : null;
    await this.repo.update(user.id, {
      isLocked: false,
      failCount: 0,
      lockedUntil,
    });
    user.isLocked = false;
    user.failCount = 0;
    user.lockedUntil = lockedUntil;
  }

  async logAction(
    userId: string | undefined,
    action: string,
    ipAddress?: string,
    details?: Record<string, unknown>,
  ) {
    await this.auditLogService.logAction(userId, action, ipAddress, details);
  }

  // ── 2FA ──────────────────────────────────────────────────────────────────

  async update2FASecret(userId: string, secret: string | null) {
    await this.repo.update(userId, { twoFactorSecret: secret });
  }

  async set2FAEnabled(userId: string, enabled: boolean) {
    await this.repo.update(userId, { twoFactorEnabled: enabled });
  }

  // ── Address management ────────────────────────────────────────────────────

  async createUserAddress(userId: string, dto: CreateUserAddressDto) {
    if (dto.isDefault) {
      await this.addressRepo.update(
        { userId, isDefault: true },
        { isDefault: false },
      );
    }
    const address = this.addressRepo.create({ userId, ...dto });
    return await this.addressRepo.save(address);
  }

  async getUserAddresses(userId: string) {
    return await this.addressRepo.find({ where: { userId } });
  }

  async getUserAddress(userId: string, addressId: string) {
    const address = await this.addressRepo.findOne({
      where: { id: addressId, userId },
    });
    if (!address) throw new NotFoundException('Address not found');
    return address;
  }

  async updateUserAddress(
    userId: string,
    addressId: string,
    dto: UpdateUserAddressDto,
  ) {
    const address = await this.addressRepo.findOne({
      where: { id: addressId, userId },
    });
    if (!address) throw new NotFoundException('Address not found');
    if (dto.isDefault) {
      await this.addressRepo.update(
        { userId, isDefault: true },
        { isDefault: false },
      );
    }
    Object.assign(address, dto);
    return await this.addressRepo.save(address);
  }

  async deleteUserAddress(userId: string, addressId: string) {
    const address = await this.addressRepo.findOne({
      where: { id: addressId, userId },
    });
    if (!address) throw new NotFoundException('Address not found');
    await this.addressRepo.delete(addressId);
    return { message: 'Address deleted successfully' };
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async addToPasswordHistory(userId: string, passwordHash: string) {
    const history = this.passwordHistoryRepo.create({
      user: { id: userId },
      passwordHash,
    });
    await this.passwordHistoryRepo.save(history);
  }

  private stripSensitive(user: User) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, hashedRefreshToken, twoFactorSecret, ...rest } = user;
    return rest;
  }
}
