import { ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { PermissionService } from './permission.service';
import { ROLE } from '../user/enum/role';

describe('PermissionService — privilege escalation guards', () => {
  let service: PermissionService;
  const customRoleRepo = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const userRepo = { findOne: jest.fn(), update: jest.fn(), find: jest.fn() };
  const authRoleRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const authResourceRepo = { find: jest.fn() };
  const authActionRepo = { find: jest.fn() };
  const authUserRoleRepo = { find: jest.fn() };

  const actor = {
    id: 'staff-1',
    role: ROLE.INTERNAL_USER,
    propertyId: 'prop-1',
  };
  const target = {
    id: 'staff-2',
    role: ROLE.INTERNAL_USER,
    propertyId: 'prop-1',
  };

  beforeEach(() => {
    jest.resetAllMocks();
    const repo = (value: object) => value as unknown as Repository<any>;
    service = new PermissionService(
      repo(customRoleRepo),
      repo(userRepo),
      repo(authRoleRepo),
      repo(authResourceRepo),
      repo(authActionRepo),
      repo({}),
      repo(authUserRoleRepo),
    );
  });

  describe('getEffectiveRoleCodes', () => {
    it('only resolves the custom role inside the user own property', async () => {
      userRepo.findOne.mockResolvedValue({
        id: 'staff-1',
        propertyId: 'prop-1',
        customRoleId: 'role-x',
      });
      authUserRoleRepo.find.mockResolvedValue([
        {
          role: {
            code: 'custom_foreign',
            isActive: true,
            propertyId: 'prop-2',
          },
        },
        {
          role: { code: ROLE.INTERNAL_USER, isActive: true, propertyId: null },
        },
      ]);
      authRoleRepo.findOne.mockResolvedValue(null);

      const codes = await service.getEffectiveRoleCodes(
        'staff-1',
        ROLE.INTERNAL_USER,
      );

      expect(codes).toEqual([ROLE.INTERNAL_USER]);
      expect(authRoleRepo.findOne).toHaveBeenCalledWith({
        where: { code: 'custom_role-x', isActive: true, propertyId: 'prop-1' },
      });
    });
  });

  describe('assertCanManageUser', () => {
    beforeEach(() => {
      userRepo.findOne.mockResolvedValue({ id: 'owner-1' }); // property owner lookup
    });

    it('protects the property owner from other staff', async () => {
      await expect(
        service.assertCanManageUser(actor, { ...target, id: 'owner-1' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets the owner manage staff', async () => {
      await expect(
        service.assertCanManageUser({ ...actor, id: 'owner-1' }, target),
      ).resolves.toBeUndefined();
    });

    it('lets staff with entity.permission:manage manage other staff', async () => {
      jest.spyOn(service, 'hasPermission').mockResolvedValue(true);

      await expect(
        service.assertCanManageUser(actor, target),
      ).resolves.toBeUndefined();
    });

    it('blocks staff from managing an account holding permissions they lack', async () => {
      jest.spyOn(service, 'hasPermission').mockResolvedValue(false);
      jest
        .spyOn(service, 'getUserPermissionSet')
        .mockImplementation(async (userId: string) =>
          userId === actor.id
            ? new Set(['entity.user:update'])
            : new Set(['entity.user:update', 'entity.permission:manage']),
        );

      await expect(
        service.assertCanManageUser(actor, target),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets a system admin manage anyone', async () => {
      await expect(
        service.assertCanManageUser(
          { id: 'admin-1', role: ROLE.ADMIN },
          { ...target, id: 'owner-1' },
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('assignCustomRoleToUser', () => {
    it('refuses a role that belongs to another property', async () => {
      userRepo.findOne.mockResolvedValue(target);
      customRoleRepo.findOne.mockResolvedValue(null);

      await expect(
        service.assignCustomRoleToUser(
          actor,
          'staff-2',
          'foreign-role',
          'prop-1',
        ),
      ).rejects.toThrow('Custom role not found');
      expect(customRoleRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'foreign-role', propertyId: 'prop-1' },
      });
      expect(userRepo.update).not.toHaveBeenCalled();
    });

    it('refuses to change the caller own role', async () => {
      userRepo.findOne.mockResolvedValue({ ...target, id: actor.id });

      await expect(
        service.assignCustomRoleToUser(actor, actor.id, 'role-1', 'prop-1'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(userRepo.update).not.toHaveBeenCalled();
    });
  });
  describe('custom role permission grants', () => {
    const bookingView = { resourceKey: 'entity.booking', actions: ['view'] };
    const bookingViewDelete = {
      resourceKey: 'entity.booking',
      actions: ['view', 'delete'],
    };
    let setRolePermissions: jest.SpyInstance;

    beforeEach(() => {
      authResourceRepo.find.mockResolvedValue([{ key: 'entity.booking' }]);
      authActionRepo.find.mockResolvedValue([
        { code: 'view' },
        { code: 'delete' },
      ]);
      customRoleRepo.create.mockImplementation((v) => v);
      customRoleRepo.save.mockImplementation(async (v) => ({
        id: 'role-new',
        ...v,
      }));
      authRoleRepo.create.mockImplementation((v) => v);
      customRoleRepo.findOne.mockResolvedValue({
        id: 'role-1',
        propertyId: 'prop-1',
        name: 'Front desk',
      });
      jest.spyOn(service, 'findPropertyOwnerId').mockResolvedValue('owner-1');
      jest
        .spyOn(service, 'getUserPermissionSet')
        .mockResolvedValue(new Set(['entity.booking:view']));
      userRepo.find.mockResolvedValue([]); // holders of the edited role
      setRolePermissions = jest
        .spyOn(service as any, 'setRolePermissions')
        .mockResolvedValue(undefined);
    });

    it('lets staff create a role with permissions they hold', async () => {
      await service.createCustomRole(
        'prop-1',
        'Viewer',
        null,
        [bookingView],
        actor,
      );

      expect(customRoleRepo.save).toHaveBeenCalled();
      expect(setRolePermissions).toHaveBeenCalled();
    });

    it('refuses to create a role granting a permission the caller lacks', async () => {
      await expect(
        service.createCustomRole(
          'prop-1',
          'Deleter',
          null,
          [bookingViewDelete],
          actor,
        ),
      ).rejects.toThrow('entity.booking:delete');
      expect(customRoleRepo.save).not.toHaveBeenCalled();
    });

    it('lets the property owner and the system admin grant anything', async () => {
      await service.createCustomRole(
        'prop-1',
        'Deleter',
        null,
        [bookingViewDelete],
        { ...actor, id: 'owner-1' },
      );
      await service.createCustomRole(
        'prop-1',
        'Deleter',
        null,
        [bookingViewDelete],
        { id: 'admin-1', role: ROLE.ADMIN },
      );

      expect(customRoleRepo.save).toHaveBeenCalledTimes(2);
    });

    it('refuses to add a permission the caller lacks to an existing role', async () => {
      jest
        .spyOn(service, 'getPermissionsForRoles')
        .mockResolvedValue([bookingView]);
      userRepo.findOne.mockResolvedValue({
        id: actor.id,
        customRoleId: 'role-other',
      });

      await expect(
        service.updateCustomRole(
          'role-1',
          'prop-1',
          { permissions: [bookingViewDelete] },
          actor,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(setRolePermissions).not.toHaveBeenCalled();
      expect(customRoleRepo.save).not.toHaveBeenCalled();
    });

    it('allows keeping permissions the caller lacks while removing others', async () => {
      jest
        .spyOn(service, 'getPermissionsForRoles')
        .mockResolvedValue([bookingViewDelete]);
      userRepo.findOne.mockResolvedValue({
        id: actor.id,
        customRoleId: 'role-other',
      });
      customRoleRepo.save.mockImplementation(async (v) => v);

      await service.updateCustomRole(
        'role-1',
        'prop-1',
        {
          permissions: [{ resourceKey: 'entity.booking', actions: ['delete'] }],
        },
        actor,
      );

      expect(setRolePermissions).toHaveBeenCalled();
    });

    it('refuses to change the permissions of the role assigned to the caller', async () => {
      jest
        .spyOn(service, 'getPermissionsForRoles')
        .mockResolvedValue([bookingViewDelete]);
      userRepo.findOne.mockResolvedValue({
        id: actor.id,
        customRoleId: 'role-1',
      });

      await expect(
        service.updateCustomRole(
          'role-1',
          'prop-1',
          { permissions: [bookingView] },
          actor,
        ),
      ).rejects.toThrow('vai trò đang được gán cho chính mình');
      expect(setRolePermissions).not.toHaveBeenCalled();
    });

    it('grants only the actions the caller holds when a module is picked', async () => {
      await service.createCustomRole(
        'prop-1',
        'Bookings',
        null,
        ['bookings'],
        actor,
      );

      expect(setRolePermissions).toHaveBeenCalledWith(expect.any(String), [
        { resourceKey: 'entity.booking', actions: ['view'] },
      ]);
    });

    it('keeps actions the role already had when a restricted caller resaves its modules', async () => {
      jest
        .spyOn(service, 'getPermissionsForRoles')
        .mockResolvedValue([bookingViewDelete]);
      userRepo.findOne.mockResolvedValue({
        id: actor.id,
        customRoleId: 'role-other',
      });
      customRoleRepo.save.mockImplementation(async (v) => v);

      await service.updateCustomRole(
        'role-1',
        'prop-1',
        { modules: ['bookings'] },
        actor,
      );

      expect(setRolePermissions).toHaveBeenCalledWith('custom_role-1', [
        { resourceKey: 'entity.booking', actions: ['view', 'delete'] },
      ]);
    });

    it('treats a resent, unchanged permission set on the own role as a plain rename', async () => {
      jest
        .spyOn(service, 'getPermissionsForRoles')
        .mockResolvedValue([bookingView]);
      userRepo.findOne.mockResolvedValue({
        id: actor.id,
        customRoleId: 'role-1',
      });
      customRoleRepo.save.mockImplementation(async (v) => v);

      await expect(
        service.updateCustomRole(
          'role-1',
          'prop-1',
          { name: 'Renamed', permissions: [bookingView] },
          actor,
        ),
      ).resolves.toMatchObject({ name: 'Renamed' });
    });
  });

  describe('module → permission mapping', () => {
    const map = (modules: string[]) =>
      (
        service as unknown as {
          mapModulesToPermissions: (
            m: string[],
          ) => { resourceKey: string; actions: string[] }[];
        }
      ).mapModulesToPermissions(modules);

    it('gives the calendar module the service catalog and cleaning requests it uses', () => {
      const permissions = map(['calendar']);
      expect(permissions).toEqual(
        expect.arrayContaining([
          { resourceKey: 'entity.service', actions: ['view'] },
          { resourceKey: 'entity.task', actions: ['view', 'create'] },
        ]),
      );
    });

    it('merges supporting grants into a selected module instead of duplicating it', () => {
      const permissions = map(['calendar', 'services']);
      const service = permissions.filter(
        (p) => p.resourceKey === 'entity.service',
      );
      expect(service).toHaveLength(1);
      expect(service[0].actions).toEqual(
        expect.arrayContaining(['view', 'create', 'delete']),
      );
    });
  });

  describe('handing out roles', () => {
    beforeEach(() => {
      jest.spyOn(service, 'findPropertyOwnerId').mockResolvedValue('owner-1');
      jest
        .spyOn(service, 'getPermissionsForRoles')
        .mockResolvedValue([
          { resourceKey: 'entity.finance', actions: ['view', 'delete'] },
        ]);
      jest
        .spyOn(service, 'getUserPermissionSet')
        .mockResolvedValue(
          new Set(['entity.finance:view', 'entity.permission:manage']),
        );
    });

    it('refuses to grant a role holding permissions the caller lacks', async () => {
      await expect(
        service.assertCanGrantRole(actor, 'prop-1', 'role-manager'),
      ).rejects.toThrow('entity.finance:delete');
      expect(service.getPermissionsForRoles).toHaveBeenCalledWith([
        'custom_role-manager',
      ]);
    });

    it('ignores page.* entries (menu visibility) when comparing', async () => {
      jest.mocked(service.getPermissionsForRoles).mockResolvedValue([
        { resourceKey: 'page.invoices', actions: ['view'] },
        { resourceKey: 'entity.finance', actions: ['view'] },
      ]);
      await expect(
        service.assertCanGrantRole(actor, 'prop-1', 'role-frontdesk'),
      ).resolves.toBeUndefined();
    });

    it('lets the owner and the system admin grant any role', async () => {
      await expect(
        service.assertCanGrantRole(
          { ...actor, id: 'owner-1' },
          'prop-1',
          'role-manager',
        ),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanGrantRole(
          { id: 'admin-1', role: ROLE.ADMIN },
          'prop-1',
          'role-manager',
        ),
      ).resolves.toBeUndefined();
    });

    it('checks the grant in assignCustomRoleToUser before writing', async () => {
      userRepo.findOne.mockResolvedValue(target);
      customRoleRepo.findOne.mockResolvedValue({
        id: 'role-manager',
        propertyId: 'prop-1',
      });
      jest.spyOn(service, 'assertCanAssignRoles').mockResolvedValue(undefined);
      jest.spyOn(service, 'assertCanManageUser').mockResolvedValue(undefined);

      await expect(
        service.assignCustomRoleToUser(
          actor,
          'staff-2',
          'role-manager',
          'prop-1',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(userRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('roles held by the owner', () => {
    beforeEach(() => {
      jest.spyOn(service, 'findPropertyOwnerId').mockResolvedValue('owner-1');
      customRoleRepo.findOne.mockResolvedValue({
        id: 'role-manager',
        propertyId: 'prop-1',
      });
      userRepo.find.mockResolvedValue([
        { id: 'owner-1', role: ROLE.INTERNAL_USER, propertyId: 'prop-1' },
      ]);
    });

    it('cannot be deleted by other staff', async () => {
      await expect(
        service.deleteCustomRole('role-manager', 'prop-1', actor),
      ).rejects.toThrow('chủ khách sạn');
      expect(userRepo.update).not.toHaveBeenCalled();
      expect(customRoleRepo.delete).not.toHaveBeenCalled();
    });

    it('can be deleted by the owner, the system admin and internal callers', async () => {
      await service.deleteCustomRole('role-manager', 'prop-1', {
        ...actor,
        id: 'owner-1',
      });
      await service.deleteCustomRole('role-manager', 'prop-1', {
        id: 'admin-1',
        role: ROLE.ADMIN,
      });
      await service.deleteCustomRole('role-manager', 'prop-1');
      expect(customRoleRepo.delete).toHaveBeenCalledTimes(3);
    });

    it('cannot lose permissions through other staff', async () => {
      authResourceRepo.find.mockResolvedValue([{ key: 'entity.booking' }]);
      authActionRepo.find.mockResolvedValue([
        { code: 'view' },
        { code: 'delete' },
      ]);
      jest
        .spyOn(service, 'getPermissionsForRoles')
        .mockResolvedValue([
          { resourceKey: 'entity.booking', actions: ['view', 'delete'] },
        ]);
      userRepo.findOne.mockResolvedValue({
        id: actor.id,
        customRoleId: 'role-other',
      });
      const setRolePermissions = jest
        .spyOn(service as any, 'setRolePermissions')
        .mockResolvedValue(undefined);

      await expect(
        service.updateCustomRole(
          'role-manager',
          'prop-1',
          {
            permissions: [{ resourceKey: 'entity.booking', actions: ['view'] }],
          },
          actor,
        ),
      ).rejects.toThrow('chủ khách sạn');
      expect(setRolePermissions).not.toHaveBeenCalled();
    });
  });
});
