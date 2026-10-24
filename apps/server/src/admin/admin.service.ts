import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Property } from '../property/entities/property.entity';
import { User } from '../user/entities/user.entity';
import { ROLE } from '../user/enum/role';
import { LOCK_REASON, isTemporarilyLocked, lockedState, unlockedState } from '../user/user-lock';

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
    const managers = propertyIds.length > 0
      ? await this.userRepo.find({
          where: { propertyId: In(propertyIds) },
          order: { createdAt: 'ASC' },
          select: ['id', 'name', 'username', 'phone', 'email', 'isLocked', 'propertyId', 'createdAt'],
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
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    // Only pending properties can be approved
    if (property.status !== 'pending') {
      throw new BadRequestException(
        `Cannot approve property in "${property.status}" status. Only pending properties can be approved.`,
      );
    }

    property.status = 'active';
    await this.propertyRepo.save(property);

    // A pending property only has its registrant, locked until approval
    await this.userRepo.update({ propertyId }, unlockedState());

    return { success: true, status: 'active' };
  }

  async rejectProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    property.status = 'rejected';
    await this.propertyRepo.save(property);

    await this.lockPropertyUsers(propertyId, LOCK_REASON.PROPERTY_REJECTED);

    return { success: true, status: 'rejected' };
  }

  async suspendProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    property.status = 'suspended';
    await this.propertyRepo.save(property);

    await this.lockPropertyUsers(propertyId, LOCK_REASON.PROPERTY_SUSPENDED);

    return { success: true, status: 'suspended' };
  }

  async restoreProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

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
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    // Lock users and revoke their sessions first, then delete property
    await this.userRepo.update(
      { propertyId },
      { ...lockedState(LOCK_REASON.PROPERTY_DELETED), propertyId: null },
    );
    await this.propertyRepo.delete(propertyId);
    return { success: true };
  }

  /** Revokes every session of the property and locks the users that weren't already locked. */
  private async lockPropertyUsers(propertyId: string, reason: string) {
    await this.userRepo.update({ propertyId }, { hashedRefreshToken: null });
    await this.userRepo.update({ propertyId, isLocked: false }, lockedState(reason));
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
    if (!user) throw new Error('User not found');
    if (user.id === actorId) throw new Error('Cannot lock/unlock your own account');

    // Unlocking is allowed for every account (incl. a temporarily locked-out admin) so it can be recovered
    if (user.isLocked || (user.role === ROLE.ADMIN && isTemporarilyLocked(user))) {
      Object.assign(user, unlockedState());
      await this.userRepo.save(user);
      return { isLocked: false };
    }

    // Admin accounts can't be locked from here
    if (user.role === ROLE.ADMIN) {
      throw new Error('Cannot lock/unlock admin accounts');
    }
    await this.userRepo.update(user.id, lockedState(LOCK_REASON.ADMIN));
    return { isLocked: true };
  }
}
