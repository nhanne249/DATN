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

/** Columns to write when locking an account: also revokes the stored refresh token. */
export const lockedState = (reason: string) => ({
  isLocked: true,
  lockReason: reason,
  lockedAt: new Date(),
  hashedRefreshToken: null,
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
