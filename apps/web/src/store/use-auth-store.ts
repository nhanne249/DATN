import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type UserRole =
  | 'admin'
  | 'internal_user'
  | 'hotel_owner'
  | 'hotel_manager'
  | 'front_desk'
  | 'housekeeping'
  | 'maintenance'
  | 'laundry'
  | 'warehouse'
  | 'customer';

export interface AuthUser {
  id: string;
  role: UserRole;
  name?: string;
  phone?: string;
  propertyId?: string | null;
  propertyName?: string;
  propertySlug?: string;
}

interface AuthState {
  activePropertyId: string | null;
  user: AuthUser | null;
  hasHydrated: boolean;
  allowedModules: string[] | null;
  permissionsMap: Record<string, string[]>;
  /** true once /permissions/me has been fetched for the current session (not persisted). */
  permissionsLoaded: boolean;
  /** @deprecated refreshToken is now stored in httpOnly cookie; kept only for backward-compat reads during migration */
  refreshToken?: string | null;
  setUser: (user: AuthUser | null) => void;
  setSession: (user: AuthUser | null) => void;
  setActivePropertyId: (id: string | null) => void;
  setHasHydrated: (hydrated: boolean) => void;
  setAllowedModules: (modules: string[] | null) => void;
  setPermissionsMap: (map: Record<string, string[]>) => void;
  setPermissions: (map: Record<string, string[]>, modules: string[] | null) => void;
  hasPermission: (resource: string, action: string) => boolean;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      activePropertyId: process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || null,
      user: null,
      hasHydrated: false,
      allowedModules: null,
      permissionsMap: {},
      permissionsLoaded: false,
      refreshToken: null, // kept for backward-compat — will be removed after migration
      setUser: (user) => set({ user }),
      setSession: (user) => {
        const activePropertyId = user?.propertyId || null;
        const resolvedRole = user?.role;
        // Reset allowedModules: null = full access (admin), empty array = no access until permissions load
        const allowedModules =
          resolvedRole === 'admin' ? null : [];

        set({
          user,
          refreshToken: null,
          activePropertyId,
          allowedModules,
          permissionsMap: {},
          permissionsLoaded: resolvedRole === 'admin',
        });
      },
      setActivePropertyId: (id) => set({ activePropertyId: id }),
      setHasHydrated: (hydrated) => set({ hasHydrated: hydrated }),
      setAllowedModules: (modules) => set({ allowedModules: modules }),
      setPermissionsMap: (map) => set({ permissionsMap: map }),
      setPermissions: (map, modules) =>
        set({ permissionsMap: map, allowedModules: modules, permissionsLoaded: true }),
      hasPermission: (resource, action) => {
        const state = get();
        const user = state.user;
        if (!user) return false;
        if (user.role === 'admin') return true;
        if (!resource) return false;
        const actions = state.permissionsMap?.[resource];
        return Array.isArray(actions) ? actions.includes(action) : false;
      },
      logout: () =>
        set({
          refreshToken: null,
          activePropertyId: null,
          user: null,
          allowedModules: null,
          permissionsMap: {},
          permissionsLoaded: false,
        }),
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({
        activePropertyId: state.activePropertyId,
        user: state.user,
        allowedModules: state.allowedModules,
        permissionsMap: state.permissionsMap,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
