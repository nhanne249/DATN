import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AdminService } from './admin.service';
import { Property } from '../property/entities/property.entity';
import { User } from '../user/entities/user.entity';

describe('AdminService', () => {
  let service: AdminService;
  let propertyRepo: jest.Mocked<Repository<Property>>;
  let userRepo: jest.Mocked<Repository<User>>;

  const mockProperty = (overrides: Partial<Property> = {}): Property =>
    ({
      id: 'prop-1',
      name: 'Test Hotel',
      slug: 'test-hotel',
      status: 'pending',
      createdAt: new Date(),
      ...overrides,
    }) as Property;

  const mockUser = (overrides: Partial<User> = {}): User =>
    ({
      id: 'user-1',
      name: 'Manager',
      username: 'manager1',
      role: 'hotel_manager',
      propertyId: 'prop-1',
      isLocked: true,
      failCount: 3,
      createdAt: new Date(),
      ...overrides,
    }) as User;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        {
          provide: getRepositoryToken(Property),
          useValue: {
            find: jest.fn(),
            findOne: jest.fn(),
            save: jest.fn(),
            delete: jest.fn(),
            count: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(User),
          useValue: {
            find: jest.fn(),
            findOne: jest.fn(),
            save: jest.fn(),
            update: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
    propertyRepo = module.get(getRepositoryToken(Property));
    userRepo = module.get(getRepositoryToken(User));
  });

  describe('approveProperty', () => {
    it('should set status to active and unlock manager', async () => {
      propertyRepo.findOne.mockResolvedValue(mockProperty({ status: 'pending' }));
      propertyRepo.save.mockResolvedValue(mockProperty({ status: 'active' }));
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.approveProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'active' });
      expect(propertyRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' }),
      );
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1' },
        { isLocked: false, failCount: 0 },
      );
    });

    it('should throw if property not found', async () => {
      propertyRepo.findOne.mockResolvedValue(null);

      await expect(service.approveProperty('nonexistent')).rejects.toThrow('Property not found');
    });
  });

  describe('restoreProperty', () => {
    it('should set status to active and unlock manager (separate from approve)', async () => {
      propertyRepo.findOne.mockResolvedValue(mockProperty({ status: 'suspended' }));
      propertyRepo.save.mockResolvedValue(mockProperty({ status: 'active' }));
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.restoreProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'active' });
      expect(propertyRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' }),
      );
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1' },
        { isLocked: false, failCount: 0 },
      );
    });

    it('should throw if property not found', async () => {
      propertyRepo.findOne.mockResolvedValue(null);

      await expect(service.restoreProperty('nonexistent')).rejects.toThrow('Property not found');
    });
  });

  describe('suspendProperty', () => {
    it('should set status to suspended and lock all users', async () => {
      propertyRepo.findOne.mockResolvedValue(mockProperty({ status: 'active' }));
      propertyRepo.save.mockResolvedValue(mockProperty({ status: 'suspended' }));
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.suspendProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'suspended' });
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1' },
        { isLocked: true },
      );
    });
  });

  describe('rejectProperty', () => {
    it('should set status to rejected without locking users', async () => {
      propertyRepo.findOne.mockResolvedValue(mockProperty({ status: 'pending' }));
      propertyRepo.save.mockResolvedValue(mockProperty({ status: 'rejected' }));

      const result = await service.rejectProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'rejected' });
      expect(userRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('toggleUserLock', () => {
    it('should toggle lock for non-admin user', async () => {
      userRepo.findOne.mockResolvedValue(mockUser({ isLocked: false }));
      userRepo.save.mockResolvedValue(mockUser({ isLocked: true }));

      const result = await service.toggleUserLock('user-1', 'admin-1');

      expect(result).toEqual({ isLocked: true });
    });

    it('should reset failCount and lockedAt when unlocking', async () => {
      userRepo.findOne.mockResolvedValue(mockUser({ isLocked: true, failCount: 5 }));
      userRepo.save.mockResolvedValue(mockUser({ isLocked: false, failCount: 0 }));

      const result = await service.toggleUserLock('user-1', 'admin-1');

      expect(result).toEqual({ isLocked: false });
      expect(userRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ failCount: 0, lockedAt: null }),
      );
    });

    it('should REJECT locking another admin', async () => {
      userRepo.findOne.mockResolvedValue(mockUser({ role: 'admin' }));

      await expect(service.toggleUserLock('admin-2', 'admin-1')).rejects.toThrow(
        'Cannot lock/unlock admin accounts',
      );
    });

    it('should REJECT locking oneself (admin)', async () => {
      userRepo.findOne.mockResolvedValue(mockUser({ id: 'admin-1', role: 'admin' }));

      await expect(service.toggleUserLock('admin-1', 'admin-1')).rejects.toThrow(
        'Cannot lock/unlock admin accounts',
      );
    });

    it('should throw if user not found', async () => {
      userRepo.findOne.mockResolvedValue(null);

      await expect(service.toggleUserLock('nonexistent', 'admin-1')).rejects.toThrow(
        'User not found',
      );
    });
  });

  describe('deleteProperty', () => {
    it('should delete property', async () => {
      propertyRepo.delete.mockResolvedValue({} as any);

      const result = await service.deleteProperty('prop-1');

      expect(result).toEqual({ success: true });
      expect(propertyRepo.delete).toHaveBeenCalledWith('prop-1');
    });
  });

  describe('getPropertyStats', () => {
    it('should return counts for all statuses', async () => {
      propertyRepo.count
        .mockResolvedValueOnce(10)  // total
        .mockResolvedValueOnce(3)   // pending
        .mockResolvedValueOnce(5)   // active
        .mockResolvedValueOnce(1)   // suspended
        .mockResolvedValueOnce(1);  // rejected

      const result = await service.getPropertyStats();

      expect(result).toEqual({
        total: 10,
        pending: 3,
        active: 5,
        suspended: 1,
        rejected: 1,
      });
    });
  });
});
