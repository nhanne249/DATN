import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from './permission.guard';
import { PermissionService } from '../../permission/permission.service';
import { ROLE } from '../../user/enum/role';

describe('PermissionGuard', () => {
    let guard: PermissionGuard;
    let reflector: Reflector;
    let permissionService: jest.Mocked<Pick<PermissionService, 'hasPermission'>>;

    beforeEach(() => {
        reflector = new Reflector();
        permissionService = {
            hasPermission: jest.fn(),
        } as any;
        guard = new PermissionGuard(reflector, permissionService as unknown as PermissionService);
    });

    it('allows admin users without checking permissions', async () => {
        const context = {
            switchToHttp: () => ({
                getRequest: () => ({ user: { id: 'u1', role: ROLE.ADMIN } }),
            }),
            getHandler: () => ({}),
            getClass: () => class { },
        } as unknown as ExecutionContext;

        await expect(guard.canActivate(context)).resolves.toBe(true);
        expect(permissionService.hasPermission).not.toHaveBeenCalled();
    });

    it('denies when the user lacks the required permission', async () => {
        jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue({ resource: 'entity.channel_manager', action: 'view' } as any);
        permissionService.hasPermission.mockResolvedValue(false);
        const context = {
            switchToHttp: () => ({
                getRequest: () => ({ user: { id: 'u1', role: ROLE.INTERNAL_USER } }),
            }),
            getHandler: () => ({}),
            getClass: () => class { },
        } as unknown as ExecutionContext;

        await expect(guard.canActivate(context)).rejects.toThrow('Bạn không có quyền thực hiện hành động này');
    });
});
