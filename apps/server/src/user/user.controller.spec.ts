import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { ROLE } from './enum/role';

describe('UserController — Address Ownership', () => {
  let controller: UserController;
  let userService: jest.Mocked<UserService>;

  const mockAddress = (overrides: Record<string, unknown> = {}) => ({
    id: 'addr-1',
    userId: 'user-1',
    street: '123 Main St',
    city: 'HCM',
    ...overrides,
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
      providers: [
        {
          provide: UserService,
          useValue: {
            getUserAddresses: jest.fn(),
            getUserAddress: jest.fn(),
            createUserAddress: jest.fn(),
            updateUserAddress: jest.fn(),
            deleteUserAddress: jest.fn(),
            findOne: jest.fn(),
            findInternalUsersByProperty: jest.fn(),
            createInternalUser: jest.fn(),
            updateInternalUser: jest.fn(),
            removeInternalUser: jest.fn(),
            toggleInternalUserLock: jest.fn(),
            create: jest.fn(),
            findAll: jest.fn(),
            remove: jest.fn(),
            update: jest.fn(),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<UserController>(UserController);
    userService = module.get(UserService);
  });

  const req = (userId: string) => ({ user: { id: userId, role: ROLE.CUSTOMER } });

  describe('GET /users/address/:id', () => {
    it('should return address when owner matches', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-1' }) as any);

      const result = await controller.getAddress(req('user-1') as any, 'addr-1');

      expect(result).toBeDefined();
      expect(userService.getUserAddress).toHaveBeenCalledWith('user-1', 'addr-1');
    });

    it('should throw ForbiddenException when address belongs to another user', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-2' }) as any);

      await expect(controller.getAddress(req('user-1') as any, 'addr-1')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('PATCH /users/address/:id', () => {
    it('should update address when owner matches', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-1' }) as any);
      userService.updateUserAddress.mockResolvedValue(mockAddress({ userId: 'user-1' }) as any);

      const result = await controller.updateAddress(
        req('user-1') as any,
        'addr-1',
        { street: '456 New St' } as any,
      );

      expect(result).toBeDefined();
      expect(userService.updateUserAddress).toHaveBeenCalledWith('user-1', 'addr-1', {
        street: '456 New St',
      });
    });

    it('should throw ForbiddenException when address belongs to another user', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-2' }) as any);

      await expect(
        controller.updateAddress(req('user-1') as any, 'addr-1', { street: 'x' } as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should NOT call updateUserAddress when ownership check fails', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-2' }) as any);

      await expect(
        controller.updateAddress(req('user-1') as any, 'addr-1', { street: 'x' } as any),
      ).rejects.toThrow();

      expect(userService.updateUserAddress).not.toHaveBeenCalled();
    });
  });

  describe('DELETE /users/address/:id', () => {
    it('should delete address when owner matches', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-1' }) as any);
      userService.deleteUserAddress.mockResolvedValue({ message: 'deleted' } as any);

      const result = await controller.deleteAddress(req('user-1') as any, 'addr-1');

      expect(result).toBeDefined();
      expect(userService.deleteUserAddress).toHaveBeenCalledWith('user-1', 'addr-1');
    });

    it('should throw ForbiddenException when address belongs to another user', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-2' }) as any);

      await expect(controller.deleteAddress(req('user-1') as any, 'addr-1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should NOT call deleteUserAddress when ownership check fails', async () => {
      userService.getUserAddress.mockResolvedValue(mockAddress({ userId: 'user-2' }) as any);

      await expect(controller.deleteAddress(req('user-1') as any, 'addr-1')).rejects.toThrow();

      expect(userService.deleteUserAddress).not.toHaveBeenCalled();
    });
  });
});
