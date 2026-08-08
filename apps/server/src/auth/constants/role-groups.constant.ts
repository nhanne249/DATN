import { ROLE } from '../../user/enum/role';

/**
 * Role groups for property-level access.
 *
 * Under the 3-role architecture (ADMIN, INTERNAL_USER, CUSTOMER), all property
 * staff are INTERNAL_USER. Their specific access is controlled by fine-grained
 * permissions via PermissionGuard + CustomRole.
 *
 * DESIGN NOTE: STAFF_ROLES and MANAGEMENT_ROLES are intentionally identical now.
 * When a distinction is needed (e.g. "view-only staff" vs "management"), add a new
 * role to the ROLE enum and include it only in MANAGEMENT_ROLES. The PermissionGuard
 * layer handles the actual action-level differentiation.
 *
 * PROPERTY_ROLES: roles that belong to a specific property context (for PropertyAccessGuard)
 * MANAGEMENT_ROLES: roles that can manage users/settings within a property
 * STAFF_ROLES: roles that can operate within a property (view + CRUD operational data)
 */
export const PROPERTY_ROLES: ROLE[] = [ROLE.INTERNAL_USER];

export const MANAGEMENT_ROLES: ROLE[] = [ROLE.ADMIN, ROLE.INTERNAL_USER];

export const STAFF_ROLES: ROLE[] = [ROLE.ADMIN, ROLE.INTERNAL_USER];

