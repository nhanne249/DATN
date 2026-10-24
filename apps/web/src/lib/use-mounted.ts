import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * Returns false during SSR and the hydration render, true afterwards.
 * Use it to gate client-only UI (e.g. state rehydrated from localStorage)
 * without causing hydration mismatches.
 */
export const useMounted = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
