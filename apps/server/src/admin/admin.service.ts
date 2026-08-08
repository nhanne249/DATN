import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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

    // Attach manager user for each property
    const result = await Promise.all(
      properties.map(async (p) => {
        const manager = await this.userRepo.findOne({
          where: { propertyId: p.id },
          order: { createdAt: 'ASC' },
          select: ['id', 'name', 'username', 'phone', 'email', 'isLocked', 'createdAt'],
        });
        return { ...p, manager };
      }),
    );

    return result;
  }

  async approveProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');

    property.status = 'active';
    await this.propertyRepo.save(property);

    // Unlock the manager user
    await this.userRepo.update({ propertyId }, { isLocked: false, failCount: 0 });

    return { success: true, status: 'active' };
  }

  async rejectProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');

    property.status = 'rejected';
    await this.propertyRepo.save(property);

    return { success: true, status: 'rejected' };
  }

  async suspendProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');

    property.status = 'suspended';
    await this.propertyRepo.save(property);

    // Lock all users of this property
    await this.userRepo.update({ propertyId }, { isLocked: true });

    return { success: true, status: 'suspended' };
  }

  async restoreProperty(propertyId: string) {
    const property = await this.propertyRepo.findOne({ where: { id: propertyId } });
    if (!property) throw new Error('Property not found');

    property.status = 'active';
    await this.propertyRepo.save(property);

    // Unlock the manager user
    await this.userRepo.update({ propertyId }, { isLocked: false, failCount: 0 });

    return { success: true, status: 'active' };
  }

  async deleteProperty(propertyId: string) {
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
