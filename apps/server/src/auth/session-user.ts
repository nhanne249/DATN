import { Repository } from 'typeorm';
import { User } from '../user/entities/user.entity';
import { ROLE } from '../user/enum/role';

export const INACTIVE_PROPERTY_STATUSES: string[] = [
  'pending',
  'suspended',
  'rejected',
];

/** Loads the minimal state needed to decide whether a user may (still) hold a session. */
export function loadSessionUser(
  repo: Repository<User>,
  userId: string,
): Promise<User | null> {
  return repo
    .createQueryBuilder('user')
    .leftJoin('user.property', 'property')
    .select([
      'user.id',
      'user.role',
      'user.name',
      'user.propertyId',
      'user.isLocked',
      'user.sessionsValidAfter',
      'property.id',
      'property.status',
    ])
    .where('user.id = :userId', { userId })
    .getOne();
}

/** Cache key of the per-user session state kept by JwtStrategy; evict it to apply changes at once. */
export const sessionCacheKey = (userId: string) => `auth:session:${userId}`;

/** Seconds (JWT iat granularity) before which issued tokens are revoked, or null. */
export function sessionsValidAfterSeconds(
  user: Pick<User, 'sessionsValidAfter'>,
): number | null {
  return user.sessionsValidAfter
    ? Math.floor(new Date(user.sessionsValidAfter).getTime() / 1000)
    : null;
}

/** A token issued before the user's last "end all sessions" (logout-all, password change, lock). */
export function isTokenRevoked(
  validAfterSeconds: number | null,
  issuedAt?: number,
): boolean {
  if (validAfterSeconds === null) return false;
  return typeof issuedAt !== 'number' || issuedAt < validAfterSeconds;
}

/**
 * Returns why the user may not hold a session, or null when the session is allowed. The temporary
 * lock after failed logins is deliberately absent: it only blocks new logins, otherwise anyone could
 * end a user's live sessions by typing a wrong password five times.
 */
export function sessionBlockReason(user: User | null): string | null {
  if (!user) return 'User not found';
  if (user.isLocked) return 'Account is locked';
  if (
    user.role !== ROLE.ADMIN &&
    user.propertyId &&
    user.property &&
    INACTIVE_PROPERTY_STATUSES.includes(user.property.status)
  ) {
    return 'Property is not active';
  }
  return null;
}
