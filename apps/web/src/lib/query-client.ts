import { QueryClient } from '@tanstack/react-query';

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        retry: 1,
      },
    },
  });

let browserQueryClient: QueryClient | undefined;

/**
 * Shared QueryClient. On the server a new client is created per call (no
 * cross-request leakage); in the browser a single instance is reused so that
 * non-React code (axios interceptor, logout) can clear the cache.
 */
export const getQueryClient = (): QueryClient => {
  if (typeof window === 'undefined') return createQueryClient();
  if (!browserQueryClient) browserQueryClient = createQueryClient();
  return browserQueryClient;
};
