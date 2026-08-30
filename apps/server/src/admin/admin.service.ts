import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Property } from '../property/entities/property.entity';
import { User } from '../user/entities/user.entity';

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

    // Unlock the manager user
    await this.userRepo.update({ propertyId }, { isLocked: false, failCount: 0 });

    return { success: true, status: 'active' };
  }

  async rejectProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    property.status = 'rejected';
    await this.propertyRepo.save(property);

    // Lock all users of this rejected property
    await this.userRepo.update({ propertyId }, { isLocked: true });

    return { success: true, status: 'rejected' };
  }

  async suspendProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    property.status = 'suspended';
    await this.propertyRepo.save(property);

    // Lock all users of this property and reset failCount
    await this.userRepo.update({ propertyId }, { isLocked: true, failCount: 0 });

    return { success: true, status: 'suspended' };
  }

  async restoreProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    property.status = 'active';
    await this.propertyRepo.save(property);

    // Unlock the manager user
    await this.userRepo.update({ propertyId }, { isLocked: false, failCount: 0 });

    return { success: true, status: 'active' };
  }

  async deleteProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');

    // Lock users first, then delete property
    await this.userRepo.update({ propertyId }, { isLocked: true, propertyId: null });
    await this.propertyRepo.delete(propertyId);
    return { success: true };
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

    // Prevent admin from locking another admin (or themselves)
    if (user.role === 'admin') {
      throw new Error('Cannot lock/unlock admin accounts');
    }

    user.isLocked = !user.isLocked;
    if (!user.isLocked) {
      user.failCount = 0;
      user.lockedAt = null;
    }
    await this.userRepo.save(user);
    return { isLocked: user.isLocked };
  }
}
