import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AdminService } from './admin.service';
import { Property } from '../property/entities/property.entity';
import { User } from '../user/entities/user.entity';
import { ROLE } from '../user/enum/role';

const UNLOCKED = {
  isLocked: false,
  lockReason: null,
  lockedAt: null,
  lockedUntil: null,
  failCount: 0,
};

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
      role: ROLE.INTERNAL_USER,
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
    it('should set status to active and unlock the pending registrant', async () => {
      propertyRepo.findOne.mockResolvedValue(
        mockProperty({ status: 'pending' }),
      );
      propertyRepo.save.mockResolvedValue(mockProperty({ status: 'active' }));
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.approveProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'active' });
      expect(propertyRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' }),
      );
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1' },
        UNLOCKED,
      );
    });

    it('should refuse to approve a property that is not pending', async () => {
      propertyRepo.findOne.mockResolvedValue(
        mockProperty({ status: 'suspended' }),
      );

      await expect(service.approveProperty('prop-1')).rejects.toThrow(
        'Chỉ có thể duyệt khách sạn đang chờ duyệt',
      );
      expect(userRepo.update).not.toHaveBeenCalled();
    });

    it('should throw if property not found', async () => {
      propertyRepo.findOne.mockResolvedValue(null);

      await expect(service.approveProperty('nonexistent')).rejects.toThrow(
        'Không tìm thấy khách sạn',
      );
    });
  });

  describe('restoreProperty', () => {
    it('should set status to active and only unlock users locked by the property status', async () => {
      propertyRepo.findOne.mockResolvedValue(
        mockProperty({ status: 'suspended' }),
      );
      propertyRepo.save.mockResolvedValue(mockProperty({ status: 'active' }));
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.restoreProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'active' });
      expect(propertyRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' }),
      );
      expect(userRepo.update).toHaveBeenCalledTimes(1);
      expect(userRepo.update).toHaveBeenCalledWith(
        {
          propertyId: 'prop-1',
          isLocked: true,
          lockReason: In([
            'property_suspended',
            'property_rejected',
            'pending_approval',
          ]),
        },
        UNLOCKED,
      );
    });

    it('should throw if property not found', async () => {
      propertyRepo.findOne.mockResolvedValue(null);

      await expect(service.restoreProperty('nonexistent')).rejects.toThrow(
        'Không tìm thấy khách sạn',
      );
    });
  });

  describe('suspendProperty', () => {
    it('should set status to suspended, revoke sessions and lock users not already locked', async () => {
      propertyRepo.findOne.mockResolvedValue(
        mockProperty({ status: 'active' }),
      );
      propertyRepo.save.mockResolvedValue(
        mockProperty({ status: 'suspended' }),
      );
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.suspendProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'suspended' });
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1' },
        { hashedRefreshToken: null },
      );
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1', isLocked: false },
        expect.objectContaining({
          isLocked: true,
          lockReason: 'property_suspended',
          hashedRefreshToken: null,
        }),
      );
    });
  });

  describe('rejectProperty', () => {
    it('should set status to rejected and lock users with the rejection reason', async () => {
      propertyRepo.findOne.mockResolvedValue(
        mockProperty({ status: 'pending' }),
      );
      propertyRepo.save.mockResolvedValue(mockProperty({ status: 'rejected' }));
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.rejectProperty('prop-1');

      expect(result).toEqual({ success: true, status: 'rejected' });
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1' },
        { hashedRefreshToken: null },
      );
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1', isLocked: false },
        expect.objectContaining({
          isLocked: true,
          lockReason: 'property_rejected',
        }),
      );
    });
  });

  describe('toggleUserLock', () => {
    it('should lock a non-admin user with the admin reason and revoke its session', async () => {
      userRepo.findOne.mockResolvedValue(mockUser({ isLocked: false }));
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.toggleUserLock('user-1', 'admin-1');

      expect(result).toEqual({ isLocked: true });
      expect(userRepo.update).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({
          isLocked: true,
          lockReason: 'admin',
          hashedRefreshToken: null,
        }),
      );
    });

    it('should reset failCount, lockedAt and the temporary lock when unlocking', async () => {
      userRepo.findOne.mockResolvedValue(
        mockUser({ isLocked: true, failCount: 5 }),
      );
      userRepo.save.mockResolvedValue(
        mockUser({ isLocked: false, failCount: 0 }),
      );

      const result = await service.toggleUserLock('user-1', 'admin-1');

      expect(result).toEqual({ isLocked: false });
      expect(userRepo.save).toHaveBeenCalledWith(
        expect.objectContaining(UNLOCKED),
      );
    });

    it('should clear the temporary (failed-login) lock of an admin account', async () => {
      userRepo.findOne.mockResolvedValue(
        mockUser({
          id: 'admin-2',
          role: ROLE.ADMIN,
          isLocked: false,
          lockedUntil: new Date(Date.now() + 60_000),
        }),
      );
      userRepo.save.mockImplementation(async (u) => u as User);

      const result = await service.toggleUserLock('admin-2', 'admin-1');

      expect(result).toEqual({ isLocked: false });
      expect(userRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ lockedUntil: null }),
      );
    });

    it('should REJECT locking another admin', async () => {
      userRepo.findOne.mockResolvedValue(
        mockUser({ id: 'admin-2', role: ROLE.ADMIN, isLocked: false }),
      );

      await expect(
        service.toggleUserLock('admin-2', 'admin-1'),
      ).rejects.toThrow('Không thể khoá tài khoản admin');
      expect(userRepo.update).not.toHaveBeenCalled();
    });

    it('should allow unlocking a locked-out admin account', async () => {
      userRepo.findOne.mockResolvedValue(
        mockUser({ id: 'admin-2', role: ROLE.ADMIN, isLocked: true }),
      );
      userRepo.save.mockImplementation(async (u) => u as User);

      await expect(
        service.toggleUserLock('admin-2', 'admin-1'),
      ).resolves.toEqual({
        isLocked: false,
      });
    });

    it('should REJECT toggling oneself', async () => {
      userRepo.findOne.mockResolvedValue(
        mockUser({ id: 'admin-1', role: ROLE.ADMIN }),
      );

      await expect(
        service.toggleUserLock('admin-1', 'admin-1'),
      ).rejects.toThrow('Không thể khoá/mở khoá tài khoản của chính bạn');
    });

    it('should throw if user not found', async () => {
      userRepo.findOne.mockResolvedValue(null);

      await expect(
        service.toggleUserLock('nonexistent', 'admin-1'),
      ).rejects.toThrow('Không tìm thấy user');
    });
  });

  describe('deleteProperty', () => {
    it('should lock users, revoke their sessions and delete the property', async () => {
      propertyRepo.findOne.mockResolvedValue(
        mockProperty({ status: 'active' }),
      );
      propertyRepo.delete.mockResolvedValue({} as any);
      userRepo.update.mockResolvedValue({} as any);

      const result = await service.deleteProperty('prop-1');

      expect(result).toEqual({ success: true });
      expect(userRepo.update).toHaveBeenCalledWith(
        { propertyId: 'prop-1' },
        expect.objectContaining({
          isLocked: true,
          lockReason: 'property_deleted',
          hashedRefreshToken: null,
          propertyId: null,
        }),
      );
      expect(propertyRepo.delete).toHaveBeenCalledWith('prop-1');
    });

    it('should throw if property not found', async () => {
      propertyRepo.findOne.mockResolvedValue(null);

      await expect(service.deleteProperty('nonexistent')).rejects.toThrow(
        'Không tìm thấy khách sạn',
      );
      expect(propertyRepo.delete).not.toHaveBeenCalled();
    });
  });

  describe('getPropertyStats', () => {
    it('should return counts for all statuses', async () => {
      propertyRepo.count
        .mockResolvedValueOnce(10) // total
        .mockResolvedValueOnce(3) // pending
        .mockResolvedValueOnce(5) // active
        .mockResolvedValueOnce(1) // suspended
        .mockResolvedValueOnce(1); // rejected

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
