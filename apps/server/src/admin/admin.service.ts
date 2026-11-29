import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { sessionCacheKey } from '../auth/session-user';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Property } from '../property/entities/property.entity';
import { User } from '../user/entities/user.entity';
import { ROLE } from '../user/enum/role';
import {
  LOCK_REASON,
  isTemporarilyLocked,
  lockedState,
  unlockedState,
} from '../user/user-lock';

const PROPERTY_NOT_FOUND = 'Không tìm thấy khách sạn';

// Locks that restoring a property may lift; anything else (manual/admin locks) stays in place
const PROPERTY_LOCK_REASONS = [
  LOCK_REASON.PROPERTY_SUSPENDED,
  LOCK_REASON.PROPERTY_REJECTED,
  LOCK_REASON.PENDING_APPROVAL,
];

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @Optional() @Inject(CACHE_MANAGER) private readonly cache?: Cache,
  ) {}

  // ── Properties ─────────────────────────────────────────────────────────────

  async getAllProperties(status?: string) {
    const where = status ? { status: status as any } : {};
    const properties = await this.propertyRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });

    // Batch-load managers to avoid N+1 query
    const propertyIds = properties.map((p) => p.id);
    const managers =
      propertyIds.length > 0
        ? await this.userRepo.find({
            where: { propertyId: In(propertyIds) },
            order: { createdAt: 'ASC' },
            select: [
              'id',
              'name',
              'username',
              'phone',
              'email',
              'isLocked',
              'propertyId',
              'createdAt',
            ],
          })
        : [];

    // Build a map: propertyId → first manager (by createdAt)
    const managerMap = new Map<string, User>();
    for (const m of managers) {
      if (m.propertyId && !managerMap.has(m.propertyId)) {
        managerMap.set(m.propertyId, m);
      }
    }

    return properties.map((p) => ({
      ...p,
      manager: managerMap.get(p.id) || null,
    }));
  }

  async approveProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException(PROPERTY_NOT_FOUND);

    // Only pending properties can be approved
    if (property.status !== 'pending') {
      throw new BadRequestException(
        `Chỉ có thể duyệt khách sạn đang chờ duyệt (trạng thái hiện tại: "${property.status}").`,
      );
    }

    property.status = 'active';
    await this.propertyRepo.save(property);

    // A pending property only has its registrant, locked until approval
    await this.userRepo.update({ propertyId }, unlockedState());

    return { success: true, status: 'active' };
  }

  async rejectProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException(PROPERTY_NOT_FOUND);

    property.status = 'rejected';
    await this.propertyRepo.save(property);

    await this.lockPropertyUsers(propertyId, LOCK_REASON.PROPERTY_REJECTED);

    return { success: true, status: 'rejected' };
  }

  async suspendProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException(PROPERTY_NOT_FOUND);

    property.status = 'suspended';
    await this.propertyRepo.save(property);

    await this.lockPropertyUsers(propertyId, LOCK_REASON.PROPERTY_SUSPENDED);

    return { success: true, status: 'suspended' };
  }

  async restoreProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException(PROPERTY_NOT_FOUND);

    property.status = 'active';
    await this.propertyRepo.save(property);

    // Only lift the locks the suspension/rejection placed — not unrelated manual or admin locks
    await this.userRepo.update(
      { propertyId, isLocked: true, lockReason: In(PROPERTY_LOCK_REASONS) },
      unlockedState(),
    );

    return { success: true, status: 'active' };
  }

  async deleteProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException(PROPERTY_NOT_FOUND);

    // Lock users and revoke their sessions, then delete the property. The ids are read before the
    // update detaches the users, and the cache is evicted after it so no request re-caches a
    // still-valid session in between.
    const userIds = this.cache ? await this.propertyUserIds(propertyId) : [];
    await this.userRepo.update(
      { propertyId },
      { ...lockedState(LOCK_REASON.PROPERTY_DELETED), propertyId: null },
    );
    await this.evictSessions(userIds);
    await this.propertyRepo.delete(propertyId);
    return { success: true };
  }

  private async propertyUserIds(propertyId: string): Promise<string[]> {
    const users = await this.userRepo.find({
      where: { propertyId },
      select: ['id'],
    });
    return users.map((user) => user.id);
  }

  /** Drops JwtStrategy's cached session state so locks apply on the next request. */
  private async evictSessions(userIds: string[]) {
    if (!this.cache) return;
    await Promise.all(
      userIds.map((id) => this.cache!.del(sessionCacheKey(id))),
    );
  }

  private async evictPropertySessions(propertyId: string) {
    if (!this.cache) return;
    await this.evictSessions(await this.propertyUserIds(propertyId));
  }

  private async lockPropertyUsers(propertyId: string, reason: string) {
    await this.userRepo.update({ propertyId }, { hashedRefreshToken: null });
    await this.userRepo.update(
      { propertyId, isLocked: false },
      lockedState(reason),
    );
    await this.evictPropertySessions(propertyId);
  }

  async getPropertyStats() {
    const [total, pending, active, suspended, rejected] = await Promise.all([
      this.propertyRepo.count(),
      this.propertyRepo.count({ where: { status: 'pending' } }),
      this.propertyRepo.count({ where: { status: 'active' } }),
      this.propertyRepo.count({ where: { status: 'suspended' } }),
      this.propertyRepo.count({ where: { status: 'rejected' } }),
    ]);
    return { total, pending, active, suspended, rejected };
  }

  // ── Users ──────────────────────────────────────────────────────────────────

  async getAllUsers() {
    const users = await this.userRepo.find({
      order: { createdAt: 'DESC' },
      relations: ['property'],
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        phone: true,
        role: true,
        isLocked: true,
        lockedUntil: true,
        lockReason: true,
        failCount: true,
        createdAt: true,
        propertyId: true,
        property: { id: true, name: true, slug: true, status: true } as any,
      },
    });
    return users;
  }

  async toggleUserLock(userId: string, actorId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('Không tìm thấy user');
    if (user.id === actorId) {
      throw new BadRequestException(
        'Không thể khoá/mở khoá tài khoản của chính bạn',
      );
    }

    // Unlocking is allowed for every account (incl. a temporarily locked-out admin) so it can be recovered
    if (
      user.isLocked ||
      (user.role === ROLE.ADMIN && isTemporarilyLocked(user))
    ) {
      Object.assign(user, unlockedState());
      await this.userRepo.save(user);
      return { isLocked: false };
    }

    // Admin accounts can't be locked from here
    if (user.role === ROLE.ADMIN) {
      throw new BadRequestException('Không thể khoá tài khoản admin');
    }
    await this.userRepo.update(user.id, lockedState(LOCK_REASON.ADMIN));
    await this.cache?.del(sessionCacheKey(user.id));
    return { isLocked: true };
  }
}
