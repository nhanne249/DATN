import { Repository } from 'typeorm';
import { User } from '../user/entities/user.entity';
import { ROLE } from '../user/enum/role';
import { isTemporarilyLocked } from '../user/user-lock';

export const INACTIVE_PROPERTY_STATUSES: string[] = ['pending', 'suspended', 'rejected'];

/** Loads the minimal state needed to decide whether a user may (still) hold a session. */
export function loadSessionUser(repo: Repository<User>, userId: string): Promise<User | null> {
  return repo
    .createQueryBuilder('user')
    .leftJoin('user.property', 'property')
    .select([
      'user.id',
      'user.role',
      'user.name',
      'user.propertyId',
      'user.isLocked',
      'user.lockedUntil',
      'property.id',
      'property.status',
    ])
    .where('user.id = :userId', { userId })
    .getOne();
}

/** Returns why the user may not hold a session, or null when the session is allowed. */
export function sessionBlockReason(user: User | null): string | null {
  if (!user) return 'User not found';
  if (user.isLocked) return 'Account is locked';
  if (isTemporarilyLocked(user)) return 'Account is temporarily locked';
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
