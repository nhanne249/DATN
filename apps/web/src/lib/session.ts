import { getQueryClient } from '@/lib/query-client';
import { useAuthStore } from '@/store/use-auth-store';

/**
 * Clear every piece of client-side session state: the react-query cache
 * (so the next user never sees the previous user's data) and the auth store.
 * Call this AFTER `POST /auth/logout` (when there is a server session to end).
 */
export const clearClientSession = (): void => {
  getQueryClient().clear();
  useAuthStore.getState().logout();
};
