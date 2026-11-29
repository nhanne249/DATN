import { ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { Cache } from 'cache-manager';
import { Repository } from 'typeorm';
import { UserService } from './user.service';
import { PermissionService } from '../permission/permission.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { ROLE } from './enum/role';

describe('UserService — internal user management', () => {
  let service: UserService;
  const repo = {
    findOne: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const passwordHistoryRepo = {
    create: jest.fn((v) => v),
    save: jest.fn(),
    find: jest.fn(),
  };
  const permissionService = {
    assertCanAssignRoles: jest.fn(),
    assertCustomRoleInProperty: jest.fn(),
    assertCanManageUser: jest.fn(),
    assertCanGrantRole: jest.fn(),
  };
  const cache = { del: jest.fn() };

  const actor = {
    id: 'staff-1',
    role: ROLE.INTERNAL_USER,
    propertyId: 'prop-1',
  };
  const staffMember = () => ({
    id: 'staff-2',
    name: 'Staff',
    role: ROLE.INTERNAL_USER,
    propertyId: 'prop-1',
    customRoleId: 'role-front-desk',
    isLocked: false,
    lockedUntil: null,
    lockReason: null,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    passwordHistoryRepo.create.mockImplementation((v) => v);
    repo.save.mockImplementation(async (u) => u);
    service = new UserService(
      repo as unknown as Repository<any>,
      {} as Repository<any>,
      passwordHistoryRepo as unknown as Repository<any>,
      {} as AuditLogService,
      permissionService as unknown as PermissionService,
      cache as unknown as Cache,
    );
  });

  it('does not treat a resent, unchanged customRoleId as a role change', async () => {
    repo.findOne.mockResolvedValue(staffMember());

    await service.updateInternalUser(actor, 'staff-2', 'prop-1', {
      name: 'Renamed',
      customRoleId: 'role-front-desk',
    });

    expect(permissionService.assertCanAssignRoles).not.toHaveBeenCalled();
    expect(permissionService.assertCanManageUser).not.toHaveBeenCalled();
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Renamed' }),
    );
  });

  it('requires role-assignment permission, a same-property role and rank for a role change', async () => {
    repo.findOne.mockResolvedValue(staffMember());

    await service.updateInternalUser(actor, 'staff-2', 'prop-1', {
      customRoleId: 'role-manager',
    });

    expect(permissionService.assertCanAssignRoles).toHaveBeenCalledWith(actor);
    expect(permissionService.assertCustomRoleInProperty).toHaveBeenCalledWith(
      'role-manager',
      'prop-1',
    );
    expect(permissionService.assertCanManageUser).toHaveBeenCalled();
    expect(permissionService.assertCanGrantRole).toHaveBeenCalledWith(
      actor,
      'prop-1',
      'role-manager',
    );
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ customRoleId: 'role-manager' }),
    );
  });

  it('refuses to hand out a role with permissions the caller lacks', async () => {
    repo.findOne.mockResolvedValue(staffMember());
    permissionService.assertCanGrantRole.mockRejectedValue(
      new ForbiddenException(),
    );

    await expect(
      service.updateInternalUser(actor, 'staff-2', 'prop-1', {
        customRoleId: 'role-manager',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('checks the role grant when creating a staff account with a role', async () => {
    permissionService.assertCanGrantRole.mockRejectedValue(
      new ForbiddenException(),
    );

    await expect(
      service.createInternalUser(actor, 'prop-1', {
        username: 'x',
        name: 'X',
        password: 'Secret1!',
        customRoleId: 'role-manager',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('forbids changing your own role', async () => {
    repo.findOne.mockResolvedValue({ ...staffMember(), id: actor.id });

    await expect(
      service.updateInternalUser(actor, actor.id, 'prop-1', {
        customRoleId: 'role-manager',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('checks rank before resetting another user password and revokes their session', async () => {
    repo.findOne.mockResolvedValue(staffMember());

    await service.updateInternalUser(actor, 'staff-2', 'prop-1', {
      newPassword: 'NewPass1!',
    });

    expect(permissionService.assertCanManageUser).toHaveBeenCalled();
    expect(repo.update).toHaveBeenCalledWith(
      'staff-2',
      expect.objectContaining({
        password: expect.any(String),
        hashedRefreshToken: null,
        sessionsValidAfter: expect.any(Date),
      }),
    );
    expect(cache.del).toHaveBeenCalledWith('auth:session:staff-2');
  });

  it('ends every session (access tokens included) when users change their own password', async () => {
    jest.spyOn(service, 'findOneWithSecrets').mockResolvedValue({
      id: 'staff-1',
      password: await bcrypt.hash('OldPass1!', 4),
    } as any);
    passwordHistoryRepo.find.mockResolvedValue([]);

    await service.changePassword('staff-1', 'OldPass1!', 'NewPass1!');

    expect(repo.update).toHaveBeenCalledWith(
      'staff-1',
      expect.objectContaining({
        password: expect.any(String),
        hashedRefreshToken: null,
        sessionsValidAfter: expect.any(Date),
      }),
    );
    expect(cache.del).toHaveBeenCalledWith('auth:session:staff-1');
  });

  it('stops before writing when the target out-ranks the caller', async () => {
    repo.findOne.mockResolvedValue(staffMember());
    permissionService.assertCanManageUser.mockRejectedValue(
      new ForbiddenException(),
    );

    await expect(
      service.updateInternalUser(actor, 'staff-2', 'prop-1', {
        newPassword: 'NewPass1!',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('locks with a manual reason and revokes the refresh token', async () => {
    repo.findOne.mockResolvedValue(staffMember());

    await expect(
      service.toggleInternalUserLock(actor, 'staff-2', 'prop-1'),
    ).resolves.toEqual({
      isLocked: true,
    });
    expect(repo.update).toHaveBeenCalledWith(
      'staff-2',
      expect.objectContaining({
        isLocked: true,
        lockReason: 'manual',
        hashedRefreshToken: null,
        sessionsValidAfter: expect.any(Date),
      }),
    );
    expect(cache.del).toHaveBeenCalledWith('auth:session:staff-2');
  });

  it('does not let property staff lift a lock placed by the platform', async () => {
    repo.findOne.mockResolvedValue({
      ...staffMember(),
      isLocked: true,
      lockReason: 'admin',
    });

    await expect(
      service.toggleInternalUserLock(actor, 'staff-2', 'prop-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.update).not.toHaveBeenCalled();
  });
});
