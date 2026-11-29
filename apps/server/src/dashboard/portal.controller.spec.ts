import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PortalController } from './portal.controller';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { REQUIRE_PERMISSION_KEY } from '../auth/decorators/require-permission.decorator';

describe('PortalController permissions', () => {
  const routes = Object.getOwnPropertyNames(PortalController.prototype).filter(
    (name) => name !== 'constructor',
  );
  const permissionOf = (name: string) =>
    Reflect.getMetadata(
      REQUIRE_PERMISSION_KEY,
      (PortalController.prototype as unknown as Record<string, object>)[name],
    ) as { resource: string; action: string } | undefined;
  /** Routes that act on the caller's own account or the static help centre. */
  const SELF_SERVICE = new Set([
    'getAccountSummary',
    'updateAccountProfile',
    'updateAccountPassword',
    'logoutAll',
    'getHelpFaq',
    'trackHelpSearch',
    'trackGuideOpen',
  ]);

  it('runs the PermissionGuard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      PortalController,
    ) as unknown[];
    expect(guards).toContain(PermissionGuard);
  });

  it('requires a permission on every property route', () => {
    const unguarded = routes.filter(
      (name) => !SELF_SERVICE.has(name) && !permissionOf(name),
    );
    expect(unguarded).toEqual([]);
  });

  it('leaves the self-service routes permission-free', () => {
    for (const name of SELF_SERVICE) expect(permissionOf(name)).toBeUndefined();
  });

  it('uses the module permission keys for privileged writes', () => {
    expect(permissionOf('applyDynamicPricing')).toEqual({
      resource: 'entity.channel_manager',
      action: 'manage',
    });
    expect(permissionOf('connectChannel')).toEqual({
      resource: 'entity.channel_manager',
      action: 'create',
    });
    expect(permissionOf('createRecurringExpense')).toEqual({
      resource: 'entity.finance',
      action: 'create',
    });
    expect(permissionOf('createEInvoice')).toEqual({
      resource: 'entity.e_invoice',
      action: 'create',
    });
  });
});
