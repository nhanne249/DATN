import { getModuleKeyForPath, MODULES } from './modules';
import { UserRole, useAuthStore } from '@/store/use-auth-store';

const FULL_ACCESS_ROLES: UserRole[] = ['admin'];

// Always accessible regardless of modules
const ALWAYS_ALLOWED: string[] = ['/dashboard', '/dashboard/account', '/dashboard/help'];

// Only accessible to roles that can manage the property
const MANAGER_ONLY_PATHS: string[] = ['/dashboard/settings'];

export const canAccessPath = (
  role: UserRole | undefined,
  pathname: string,
  allowedModules: string[] | null = null,
  permissionsMap: Record<string, string[]> | null = null,
): boolean => {
  if (!role) return false;
  if (FULL_ACCESS_ROLES.includes(role)) return true;

  // ── Admin-only pages ─────────────────────────────────────────────────
  const ADMIN_ONLY_PATHS = [
    '/dashboard/settings/permission-management',
    '/dashboard/admin/',
  ];
  if (ADMIN_ONLY_PATHS.some((p) => pathname.startsWith(p))) {
    return role === 'admin';
  }

  // ── Settings sub-paths: check against permissionsMap ──────────────────
  if (pathname.startsWith('/dashboard/settings')) {
    // Map settings path to the correct module key for permission check
    const settingsModuleMap: Record<string, string> = {
      '/dashboard/settings/users': 'users',
      '/dashboard/settings/permissions': 'permissions',
      '/dashboard/settings/automation': 'tasks',
      '/dashboard/settings/labels': 'rooms',
      '/dashboard/settings/categories': 'rooms',
      '/dashboard/settings/sources': 'bookings',
      '/dashboard/settings/payment-methods': 'finance',
      '/dashboard/settings/bank-accounts': 'finance',
      '/dashboard/settings/templates': 'invoices',
    };

    // Find the most specific matching path
    for (const [path, moduleKey] of Object.entries(settingsModuleMap)) {
      if (pathname.startsWith(path)) {
        // Check permissionsMap first, then allowedModules
        if (permissionsMap?.[`page.${moduleKey}`]?.includes('view')) return true;
        return allowedModules ? allowedModules.includes(moduleKey) : true;
      }
    }

    // General settings page and info page — allow if user has any settings access
    return allowedModules ? (
      allowedModules.includes('users') ||
      allowedModules.includes('permissions') ||
      allowedModules.includes('rooms')
    ) : true;
  }

  // Always allowed paths
  if (
    ALWAYS_ALLOWED.some((p) => {
      if (p === '/dashboard') return pathname === '/dashboard';
      return pathname === p || pathname.startsWith(p + '/');
    })
  ) {
    return true;
  }

  if (allowedModules === null) return true; // full access

  const moduleKey = getModuleKeyForPath(pathname);
  if (!moduleKey) return false;

  const directPagePermission = permissionsMap?.[`page.${moduleKey}`]?.includes('view');
  if (directPagePermission) return true;

  return allowedModules.includes(moduleKey);
};

export const getDefaultPathForRole = (
  role: UserRole | undefined,
  allowedModules?: string[] | null,
): string => {
  if (!role) return '/login';
  if (FULL_ACCESS_ROLES.includes(role)) return '/dashboard';
  if (!allowedModules?.length) return '/dashboard';
  const first = MODULES.find((m) => allowedModules.includes(m.key));
  return first ? first.route : '/dashboard';
};
