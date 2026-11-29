import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import * as speakeasy from 'speakeasy';
import { AuthService } from './auth.service';
import { UserService } from '../user/user.service';
import { PropertyService } from '../property/property.service';
import { PermissionService } from '../permission/permission.service';
import { ROLE } from '../user/enum/role';

const ACCESS_SECRET = 'a'.repeat(32);
const REFRESH_SECRET = 'r'.repeat(32);

describe('AuthService', () => {
  let service: AuthService;
  let users: Record<string, any>;
  let properties: Record<string, jest.Mock>;
  const jwt = new JwtService({});
  const config = {
    get: (key: string, fallback?: string) =>
      ({
        JWT_ACCESS_SECRET: ACCESS_SECRET,
        JWT_REFRESH_SECRET: REFRESH_SECRET,
      })[key] ?? fallback,
  } as unknown as ConfigService;

  const hotel = {
    id: 'prop-1',
    name: 'Hotel',
    slug: 'hotel',
    status: 'active',
  };
  let passwordHash: string;

  const hotelUser = (overrides: Record<string, unknown> = {}) => ({
    id: 'user-1',
    username: 'admin',
    name: 'Owner',
    role: ROLE.INTERNAL_USER,
    propertyId: 'prop-1',
    password: passwordHash,
    isLocked: false,
    lockedUntil: null,
    failCount: 0,
    twoFactorEnabled: false,
    ...overrides,
  });

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('Secret1!', 4);
  });

  beforeEach(() => {
    users = {
      findForLogin: jest.fn(),
      findAdminForLogin: jest.fn(),
      findOneWithSecrets: jest.fn(),
      releaseLegacyAutoLock: jest.fn(),
      handleFailedLogin: jest.fn(),
      resetFailedLogin: jest.fn(),
      logAction: jest.fn(),
      setHashedRefreshToken: jest.fn(),
      rotateRefreshToken: jest.fn().mockResolvedValue(true),
      repo: { update: jest.fn() },
    };
    properties = {
      findBySlug: jest.fn().mockResolvedValue(hotel),
      findById: jest.fn().mockResolvedValue(hotel),
    };
    service = new AuthService(
      users as unknown as UserService,
      properties as unknown as PropertyService,
      jwt,
      config,
      {} as PermissionService,
    );
  });

  const login = (username = 'admin', password = 'Secret1!') =>
    service.login({ hotelSlug: 'hotel', username, password });

  it('prefers the hotel account over the system admin with the same username', async () => {
    users.findForLogin.mockResolvedValue(hotelUser());

    const result = await login();

    expect(users.findAdminForLogin).not.toHaveBeenCalled();
    expect('user' in result && result.user.role).toBe(ROLE.INTERNAL_USER);
    expect(users.setHashedRefreshToken).toHaveBeenCalledWith(
      'user-1',
      expect.any(String),
    );
  });

  it('logs the system admin in with the hotel as context without persisting it', async () => {
    users.findForLogin.mockResolvedValue(null);
    users.findAdminForLogin.mockResolvedValue(
      hotelUser({ id: 'admin-1', role: ROLE.ADMIN, propertyId: null }),
    );

    const result = await login();

    expect(users.repo.update).not.toHaveBeenCalled();
    if (!('user' in result)) throw new Error('expected a session');
    expect(result.user.propertyId).toBe('prop-1');
    const payload = await jwt.verifyAsync(result.accessToken, {
      secret: ACCESS_SECRET,
    });
    expect(payload).toMatchObject({
      sub: 'admin-1',
      role: ROLE.ADMIN,
      propertyId: 'prop-1',
    });
  });

  it('counts a wrong password as a failed attempt', async () => {
    users.findForLogin.mockResolvedValue(hotelUser());

    await expect(login('admin', 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(users.handleFailedLogin).toHaveBeenCalledWith('user-1');
    expect(users.setHashedRefreshToken).not.toHaveBeenCalled();
  });

  it('rejects a temporarily locked account before checking the password', async () => {
    users.findForLogin.mockResolvedValue(
      hotelUser({ lockedUntil: new Date(Date.now() + 10 * 60_000) }),
    );

    await expect(login('admin', 'wrong')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(users.handleFailedLogin).not.toHaveBeenCalled();
  });

  it('refuses users of a suspended property after a correct password', async () => {
    properties.findBySlug.mockResolvedValue({ ...hotel, status: 'suspended' });
    users.findForLogin.mockResolvedValue(hotelUser());

    await expect(login()).rejects.toBeInstanceOf(ForbiddenException);
    expect(users.setHashedRefreshToken).not.toHaveBeenCalled();
  });

  it('requires the TOTP step when 2FA is enabled and only then issues tokens', async () => {
    const secret = speakeasy.generateSecret({ length: 20 }).base32;
    const user = hotelUser({ twoFactorEnabled: true, twoFactorSecret: secret });
    users.findForLogin.mockResolvedValue(user);
    users.findOneWithSecrets.mockResolvedValue(user);

    const first = await login();
    expect(first).toEqual({
      requires2FA: true,
      challengeToken: expect.any(String),
    });
    expect(users.setHashedRefreshToken).not.toHaveBeenCalled();
    if (!('challengeToken' in first)) throw new Error('expected a challenge');

    await expect(
      service.loginWithTwoFactor(first.challengeToken, '000000'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(users.handleFailedLogin).toHaveBeenCalledWith('user-1');

    const code = speakeasy.totp({ secret, encoding: 'base32' });
    const session = await service.loginWithTwoFactor(
      first.challengeToken,
      code,
    );
    expect(session.user).toMatchObject({ id: 'user-1', propertySlug: 'hotel' });
    expect(session.user).not.toHaveProperty('password');
    expect(session.user).not.toHaveProperty('twoFactorSecret');
    expect(users.setHashedRefreshToken).toHaveBeenCalledWith(
      'user-1',
      expect.any(String),
    );
  });

  it('does not accept an access token as a 2FA challenge', async () => {
    const accessToken = await jwt.signAsync(
      { sub: 'user-1', role: ROLE.INTERNAL_USER },
      { secret: ACCESS_SECRET },
    );

    await expect(
      service.loginWithTwoFactor(accessToken, '123456'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(users.findOneWithSecrets).not.toHaveBeenCalled();
  });

  it('logout revokes the stored refresh token identified by an expired refresh cookie', async () => {
    const refreshToken = await jwt.signAsync(
      { sub: 'user-1', role: ROLE.INTERNAL_USER },
      { secret: REFRESH_SECRET, expiresIn: -10 },
    );
    users.findOneWithSecrets.mockResolvedValue(
      hotelUser({ hashedRefreshToken: await bcrypt.hash(refreshToken, 4) }),
    );

    await expect(service.logout({ refreshToken })).resolves.toEqual({
      success: true,
    });
    expect(users.setHashedRefreshToken).toHaveBeenCalledWith('user-1', null);
  });

  it('refuses to refresh tokens of a locked account', async () => {
    const refreshToken = await jwt.signAsync(
      { sub: 'user-1', role: ROLE.INTERNAL_USER },
      { secret: REFRESH_SECRET },
    );
    users.findOneWithSecrets.mockResolvedValue(
      hotelUser({
        isLocked: true,
        hashedRefreshToken: await bcrypt.hash(refreshToken, 4),
      }),
    );

    await expect(service.refreshTokens(refreshToken)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(users.setHashedRefreshToken).not.toHaveBeenCalled();
  });

  it('keeps refreshing a live session while failed logins have the account temporarily locked', async () => {
    const refreshToken = await jwt.signAsync(
      { sub: 'user-1', role: ROLE.INTERNAL_USER },
      { secret: REFRESH_SECRET },
    );
    users.findOneWithSecrets.mockResolvedValue(
      hotelUser({
        lockedUntil: new Date(Date.now() + 10 * 60_000),
        hashedRefreshToken: await bcrypt.hash(refreshToken, 4),
      }),
    );

    await expect(service.refreshTokens(refreshToken)).resolves.toMatchObject({
      accessToken: expect.any(String),
    });
  });

  it('does not resurrect a session revoked while the refresh was in flight', async () => {
    const refreshToken = await jwt.signAsync(
      { sub: 'user-1', role: ROLE.INTERNAL_USER },
      { secret: REFRESH_SECRET },
    );
    const hashedRefreshToken = await bcrypt.hash(refreshToken, 4);
    users.findOneWithSecrets.mockResolvedValue(
      hotelUser({ hashedRefreshToken }),
    );
    // logout-all / password change cleared the hash after we read it
    users.rotateRefreshToken.mockResolvedValue(false);

    await expect(service.refreshTokens(refreshToken)).rejects.toThrow(
      'Session was revoked',
    );
    expect(users.rotateRefreshToken).toHaveBeenCalledWith(
      'user-1',
      hashedRefreshToken,
      expect.any(String),
    );
  });

  it('refuses refresh tokens issued before the sessions were revoked', async () => {
    const refreshToken = await jwt.signAsync(
      { sub: 'user-1', role: ROLE.INTERNAL_USER },
      { secret: REFRESH_SECRET },
    );
    users.findOneWithSecrets.mockResolvedValue(
      hotelUser({
        hashedRefreshToken: await bcrypt.hash(refreshToken, 4),
        sessionsValidAfter: new Date(Date.now() + 60_000),
      }),
    );

    await expect(service.refreshTokens(refreshToken)).rejects.toThrow(
      'Session was revoked',
    );
    expect(users.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it('still blocks the TOTP step of a new login while temporarily locked', async () => {
    const secret = speakeasy.generateSecret({ length: 20 }).base32;
    const user = hotelUser({ twoFactorEnabled: true, twoFactorSecret: secret });
    users.findForLogin.mockResolvedValue(user);
    const first = await login();
    if (!('challengeToken' in first)) throw new Error('expected a challenge');
    users.findOneWithSecrets.mockResolvedValue({
      ...user,
      lockedUntil: new Date(Date.now() + 10 * 60_000),
    });

    const code = speakeasy.totp({ secret, encoding: 'base32' });
    await expect(
      service.loginWithTwoFactor(first.challengeToken, code),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(users.setHashedRefreshToken).not.toHaveBeenCalled();
  });

  it('rejects Google sign-in with an unverified email', async () => {
    await expect(
      service.googleLogin({
        googleId: 'g-1',
        email: 'victim@example.com',
        emailVerified: false,
        firstName: 'A',
        lastName: 'B',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
