import { permissionService } from '@/features/settings/services/permission.service';
import { useAuthStore } from '@/store/use-auth-store';

let inFlight: Promise<string[]> | null = null;

/**
 * Fetch /permissions/me once and store the permission map + allowed modules.
 * Concurrent callers share the same request. On failure all modules are denied
 * (prevents a permission bypass) and the session is still marked as loaded so
 * the layout does not retry in a loop.
 */
export const loadMyPermissions = (): Promise<string[]> => {
  if (inFlight) return inFlight;

  inFlight = permissionService
    .getMyPermissions()
    .then((res) => {
      const map: Record<string, string[]> = {};
      const modules: string[] = [];
      for (const item of res.data?.permissions || []) {
        map[item.resourceKey] = item.actions;
        if (item.resourceKey.startsWith('page.') && item.actions.includes('view')) {
          modules.push(item.resourceKey.replace('page.', ''));
        }
      }
      useAuthStore.getState().setPermissions(map, modules);
      return modules;
    })
    .catch(() => {
      useAuthStore.getState().setPermissions({}, []);
      return [] as string[];
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
};
