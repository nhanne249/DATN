export const MAX_FAILED_LOGINS = 5;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;

export const LOCK_REASON = {
  MANUAL: 'manual',
  ADMIN: 'admin',
  PENDING_APPROVAL: 'pending_approval',
  PROPERTY_SUSPENDED: 'property_suspended',
  PROPERTY_REJECTED: 'property_rejected',
  PROPERTY_DELETED: 'property_deleted',
} as const;

/** Columns that end every existing session: no refresh token, older access tokens rejected. */
export const revokedSessionsState = () => ({
  hashedRefreshToken: null,
  sessionsValidAfter: new Date(),
});

/** Columns to write when locking an account: also ends its existing sessions. */
export const lockedState = (reason: string) => ({
  isLocked: true,
  lockReason: reason,
  lockedAt: new Date(),
  ...revokedSessionsState(),
});

export const unlockedState = () => ({
  isLocked: false,
  lockReason: null,
  lockedAt: null,
  lockedUntil: null,
  failCount: 0,
});

export const isTemporarilyLocked = (user: { lockedUntil?: Date | null }) =>
  !!user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now();
