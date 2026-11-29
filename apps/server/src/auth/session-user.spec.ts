import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Cache } from 'cache-manager';
import { Repository } from 'typeorm';
import { ROLE } from '../user/enum/role';
import { User } from '../user/entities/user.entity';
import {
  isTokenRevoked,
  sessionBlockReason,
  sessionCacheKey,
  sessionsValidAfterSeconds,
} from './session-user';
import { JwtStrategy } from './strategies/jwt.strategy';

const user = (overrides: Partial<User> = {}) =>
  ({
    id: 'user-1',
    role: ROLE.INTERNAL_USER,
    name: 'Staff',
    propertyId: 'prop-1',
    isLocked: false,
    lockedUntil: null,
    sessionsValidAfter: null,
    property: { id: 'prop-1', status: 'active' },
    ...overrides,
  }) as unknown as User;

describe('session rules', () => {
  it('does not end live sessions over the temporary failed-login lock', () => {
    expect(
      sessionBlockReason(user({ lockedUntil: new Date(Date.now() + 60_000) })),
    ).toBeNull();
    expect(sessionBlockReason(user({ isLocked: true }))).toBe(
      'Account is locked',
    );
  });

  it('revokes tokens issued before sessionsValidAfter (second precision)', () => {
    const validAfter = sessionsValidAfterSeconds(
      user({ sessionsValidAfter: new Date('2026-11-08T10:00:00.700Z') }),
    );
    const at = (iso: string) => Date.parse(iso) / 1000;
    expect(isTokenRevoked(validAfter, at('2026-11-08T09:59:59Z'))).toBe(true);
    // Same second: a token issued right after the revocation must keep working
    expect(isTokenRevoked(validAfter, at('2026-11-08T10:00:00Z'))).toBe(false);
    expect(isTokenRevoked(validAfter, undefined)).toBe(true);
    expect(isTokenRevoked(null, at('2020-01-01T00:00:00Z'))).toBe(false);
  });
});

describe('JwtStrategy.validate', () => {
  const qb = {
    leftJoin: jest.fn(() => qb),
    select: jest.fn(() => qb),
    where: jest.fn(() => qb),
    getOne: jest.fn(),
  };
  const repo = { createQueryBuilder: jest.fn(() => qb) };
  const store = new Map<string, unknown>();
  const cache = {
    get: jest.fn((key: string) => Promise.resolve(store.get(key))),
    set: jest.fn((key: string, value: unknown) => {
      store.set(key, value);
      return Promise.resolve();
    }),
  };
  const config = {
    get: (key: string) =>
      ({
        JWT_ACCESS_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'r'.repeat(32),
      })[key],
  } as unknown as ConfigService;
  const strategy = new JwtStrategy(
    config,
    repo as unknown as Repository<User>,
    cache as unknown as Cache,
  );

  beforeEach(() => {
    store.clear();
    jest.clearAllMocks();
  });

  it('rejects an access token issued before the last "end all sessions"', async () => {
    const revokedAt = new Date();
    qb.getOne.mockResolvedValue(user({ sessionsValidAfter: revokedAt }));
    const iat = Math.floor(revokedAt.getTime() / 1000);

    await expect(
      strategy.validate({
        sub: 'user-1',
        role: ROLE.INTERNAL_USER,
        iat: iat - 60,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    // The cached state keeps rejecting it without another DB read
    await expect(
      strategy.validate({
        sub: 'user-1',
        role: ROLE.INTERNAL_USER,
        iat: iat - 60,
      }),
    ).rejects.toThrow('Session has been revoked');
    await expect(
      strategy.validate({ sub: 'user-1', role: ROLE.INTERNAL_USER, iat }),
    ).resolves.toMatchObject({ id: 'user-1' });
    expect(qb.getOne).toHaveBeenCalledTimes(1);
    expect(store.has(sessionCacheKey('user-1'))).toBe(true);
  });

  it('keeps a session alive through a temporary failed-login lock', async () => {
    qb.getOne.mockResolvedValue(
      user({ lockedUntil: new Date(Date.now() + 10 * 60_000) }),
    );

    await expect(
      strategy.validate({
        sub: 'user-1',
        role: ROLE.INTERNAL_USER,
        iat: Math.floor(Date.now() / 1000),
      }),
    ).resolves.toMatchObject({ id: 'user-1' });
  });
});
