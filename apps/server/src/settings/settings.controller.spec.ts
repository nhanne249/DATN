import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { REQUIRE_PERMISSION_KEY } from '../auth/decorators/require-permission.decorator';
import { PermissionService } from '../permission/permission.service';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';
import { ROLE } from '../user/enum/role';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

// Guards are covered by their own specs
const allowAll = { canActivate: () => true };

describe('SettingsController', () => {
  let controller: SettingsController;
  const settingsService = {
    updateLabel: jest.fn(),
    removeLabel: jest.fn(),
    getCategories: jest.fn(),
    getCategoryType: jest.fn(),
    createCategory: jest.fn(),
    updateCategory: jest.fn(),
    removeCategory: jest.fn(),
  };
  /** Permissions the acting user holds, as 'resource:action' */
  let granted: string[];
  const permissionService = {
    hasPermission: jest.fn(
      (params: { resourceKey: string; actionCode: string }) =>
        Promise.resolve(
          granted.includes(`${params.resourceKey}:${params.actionCode}`),
        ),
    ),
  };
  const req = {
    user: { id: 'user-1', role: ROLE.INTERNAL_USER },
  } as unknown as RequestWithUser;

  beforeEach(async () => {
    jest.clearAllMocks();
    granted = [];
    const module: TestingModule = await Test.createTestingModule({
      controllers: [SettingsController],
      providers: [
        { provide: SettingsService, useValue: settingsService },
        { provide: PermissionService, useValue: permissionService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(allowAll)
      .overrideGuard(RolesGuard)
      .useValue(allowAll)
      .overrideGuard(PropertyAccessGuard)
      .useValue(allowAll)
      .overrideGuard(PermissionGuard)
      .useValue(allowAll)
      .compile();

    controller = module.get<SettingsController>(SettingsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('scopes updates and deletes by the request property', async () => {
    await controller.updateLabel(
      'label-1',
      { name: 'VIP' },
      undefined,
      'prop-1',
    );
    expect(settingsService.updateLabel).toHaveBeenCalledWith(
      'label-1',
      { name: 'VIP' },
      'prop-1',
    );

    await controller.removeLabel('label-1', 'prop-1');
    expect(settingsService.removeLabel).toHaveBeenCalledWith(
      'label-1',
      'prop-1',
    );
  });

  it('gates each settings list by the module using it, never by role administration', () => {
    const gate = (handler: keyof SettingsController) =>
      Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        SettingsController.prototype[handler],
      ) as { resource: string; action: string } | undefined;

    expect(gate('getLabels')).toEqual({
      resource: 'entity.room',
      action: 'view',
    });
    // front desk (entity.booking create/update) reads sources but can't edit the list
    expect(gate('createBookingSource')).toEqual({
      resource: 'entity.booking',
      action: 'manage',
    });
    expect(gate('updateBookingSource')).toEqual({
      resource: 'entity.booking',
      action: 'manage',
    });
    expect(gate('updatePaymentMethod')).toEqual({
      resource: 'entity.finance',
      action: 'update',
    });
    expect(gate('removeBankAccount')).toEqual({
      resource: 'entity.finance',
      action: 'delete',
    });
    expect(gate('getPrintTemplates')).toEqual({
      resource: 'entity.invoice',
      action: 'view',
    });
    // templates hold the bank details printed on receipts: settings admins only
    expect(gate('upsertPrintTemplate')).toEqual({
      resource: 'entity.permission',
      action: 'create',
    });
    expect(gate('updatePrintTemplate')).toEqual({
      resource: 'entity.permission',
      action: 'update',
    });
  });

  describe('categories', () => {
    it('lets a finance user list and create expense categories', async () => {
      granted = ['entity.finance:view', 'entity.finance:create'];

      await controller.getCategories(req, 'prop-1', 'expense');
      expect(settingsService.getCategories).toHaveBeenCalledWith(
        'prop-1',
        'expense',
      );

      await controller.createCategory(req, {
        name: 'Điện nước',
        type: 'expense',
        propertyId: 'prop-1',
      });
      expect(settingsService.createCategory).toHaveBeenCalled();
    });

    it('lists only the categories the user may see when no type is given', async () => {
      granted = ['entity.finance:view'];
      await controller.getCategories(req, 'prop-1');
      expect(settingsService.getCategories).toHaveBeenLastCalledWith(
        'prop-1',
        'expense',
      );

      granted = ['entity.room:view'];
      await controller.getCategories(req, 'prop-1');
      expect(settingsService.getCategories).toHaveBeenLastCalledWith(
        'prop-1',
        undefined,
        {
          excludeType: 'expense',
        },
      );

      granted = ['entity.room:view', 'entity.finance:view'];
      await controller.getCategories(req, 'prop-1');
      expect(settingsService.getCategories).toHaveBeenLastCalledWith('prop-1');

      granted = [];
      await expect(
        controller.getCategories(req, 'prop-1'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('refuses guest categories to a finance-only user', async () => {
      granted = ['entity.finance:create'];
      await expect(
        controller.createCategory(req, {
          name: 'VIP',
          type: 'guest',
          propertyId: 'prop-1',
        }),
      ).rejects.toThrow('entity.room:create');
      expect(settingsService.createCategory).not.toHaveBeenCalled();
    });

    it('checks the stored type on update / delete, and both types when the type changes', async () => {
      settingsService.getCategoryType.mockResolvedValue('expense');
      granted = ['entity.finance:update', 'entity.finance:delete'];

      await controller.updateCategory(req, 'cat-1', { name: 'Gas' }, 'prop-1');
      expect(settingsService.updateCategory).toHaveBeenCalledWith(
        'cat-1',
        { name: 'Gas' },
        'prop-1',
      );
      await expect(
        controller.updateCategory(req, 'cat-1', { type: 'guest' }, 'prop-1'),
      ).rejects.toThrow('entity.room:update');

      await controller.removeCategory(req, 'cat-1', 'prop-1');
      expect(settingsService.removeCategory).toHaveBeenCalledWith(
        'cat-1',
        'prop-1',
      );

      settingsService.getCategoryType.mockResolvedValue('guest');
      await expect(
        controller.removeCategory(req, 'cat-2', 'prop-1'),
      ).rejects.toThrow('entity.room:delete');
    });
  });
});
