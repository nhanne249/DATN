import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { UserService } from '../user/user.service';
import { PropertyService } from '../property/property.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { PermissionService } from '../permission/permission.service';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { ROLE } from '../user/enum/role';
import { User } from '../user/entities/user.entity';
import { Property } from '../property/entities/property.entity';
import { LOCK_REASON, isTemporarilyLocked } from '../user/user-lock';
import { JwtPayload } from './strategies/jwt.strategy';
import { OAuth2Client, TokenPayload } from 'google-auth-library';
import * as speakeasy from 'speakeasy';
import * as QRCode from 'qrcode';

import { sessionsValidAfterSeconds } from './session-user';
// Slugs that can never be registered by a hotel (the system admin can log in with these)
const RESERVED_HOTEL_SLUGS = new Set(['admin', 'system', 'api', 'www', 'root']);
const TWO_FACTOR_PURPOSE = '2fa';
const TWO_FACTOR_CHALLENGE_TTL = '5m';

export interface GoogleLoginProfile {
  googleId: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
  picture?: string;
}

interface TwoFactorChallengePayload {
  sub: string;
  purpose: string;
  /** Property context chosen at login (only meaningful for the system admin) */
  pid?: string;
}

export interface TwoFactorRequiredResult {
  requires2FA: true;
  challengeToken: string;
}

export interface SessionResult {
  user: Record<string, unknown>;
  accessToken: string;
  refreshToken: string;
}

export type LoginResult = TwoFactorRequiredResult | SessionResult;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UserService,
    private readonly properties: PropertyService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly permissionService: PermissionService,
  ) {}

  async register(dto: RegisterDto) {
    if (RESERVED_HOTEL_SLUGS.has(dto.hotelSlug)) {
      throw new ConflictException('Tên định danh khách sạn đã được sử dụng');
    }

    // Check slug uniqueness
    const existingProp = await this.properties.findBySlug(dto.hotelSlug);
    if (existingProp)
      throw new ConflictException('Tên định danh khách sạn đã được sử dụng');

    // Check phone if provided
    if (dto.phone) {
      const existingPhone = await this.users.findByPhone(dto.phone);
      if (existingPhone)
        throw new ConflictException('Số điện thoại đã được đăng ký');
    }

    // Create property with status=pending (requires admin approval)
    const property = await this.properties.create({
      name: dto.hotelName,
      slug: dto.hotelSlug,
      currency: 'VND',
      timezone: 'Asia/Ho_Chi_Minh',
      status: 'pending',
    });

    // Seed default custom roles for the property and get Manager role ID
    const managerRoleId =
      await this.permissionService.seedDefaultRolesForProperty(property.id);

    // Create the first internal user for this property — locked until admin approves
    const created = await this.users.create(
      {
        username: dto.username,
        phone: dto.phone,
        name: dto.ownerName,
        password: dto.password,
        propertyId: property.id,
        customRoleId: managerRoleId,
        isLocked: true,
      },
      ROLE.INTERNAL_USER,
    );
    await this.users.repo.update(created.id, {
      lockReason: LOCK_REASON.PENDING_APPROVAL,
    });

    await this.users.logAction(
      created.id,
      'REGISTER_PENDING_APPROVAL',
      undefined,
      {
        hotelSlug: dto.hotelSlug,
        username: dto.username,
      },
    );

    // Do NOT issue tokens — user must wait for admin approval
    return {
      waitingApproval: true,
      message:
        'Đăng ký thành công! Tài khoản của bạn đang chờ quản trị viên phê duyệt. Chúng tôi sẽ thông báo khi tài khoản được kích hoạt.',
      hotelName: property.name,
      hotelSlug: property.slug,
    };
  }

  async login(dto: LoginDto, ipAddress?: string): Promise<LoginResult> {
    const property = await this.properties.findBySlug(dto.hotelSlug);

    // Hotel accounts are scoped to their property; the system admin is only used when the
    // hotel has no account with that username, so the two can never collide.
    let user: User | null = property
      ? await this.users.findForLogin(dto.username, property.id)
      : null;
    if (!user) {
      user = await this.users.findAdminForLogin(dto.username);
    }

    if (!user) {
      await this.users.logAction(undefined, 'LOGIN_FAIL', ipAddress, {
        hotelSlug: dto.hotelSlug,
        username: dto.username,
        reason: property ? 'User not found' : 'Property not found',
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.users.releaseLegacyAutoLock(user);
    if (isTemporarilyLocked(user)) {
      await this.users.logAction(user.id, 'LOGIN_FAIL', ipAddress, {
        reason: 'Temporarily locked',
      });
      throw new ForbiddenException(this.temporaryLockMessage(user));
    }

    if (!user.password) {
      throw new ForbiddenException(
        'Tài khoản không có mật khẩu (đăng nhập qua Google)',
      );
    }

    const match = await bcrypt.compare(dto.password, user.password);
    if (!match) {
      await this.users.handleFailedLogin(user.id);
      await this.users.logAction(user.id, 'LOGIN_FAIL', ipAddress, {
        reason: 'Incorrect password',
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    // For the system admin, a matching hotel is only the session's context (never persisted)
    const sessionProperty = property;
    this.assertCanAuthenticate(
      user,
      user.role === ROLE.ADMIN ? null : sessionProperty,
    );

    if (user.twoFactorEnabled) {
      // failCount is only reset once the TOTP step succeeds, so re-entering the password
      // can't be used to reset the counter between code guesses
      await this.users.logAction(user.id, 'LOGIN_2FA_REQUIRED', ipAddress, {
        hotelSlug: dto.hotelSlug,
      });
      return this.createTwoFactorChallenge(user, sessionProperty);
    }

    await this.users.resetFailedLogin(user.id);
    return this.completeLogin(user, sessionProperty, ipAddress, dto.hotelSlug);
  }

  /** Second step of a 2FA login: exchanges the challenge token + TOTP code for a session. */
  async loginWithTwoFactor(
    challengeToken: string,
    code: string,
    ipAddress?: string,
  ): Promise<SessionResult> {
    let payload: TwoFactorChallengePayload;
    try {
      payload = await this.jwt.verifyAsync<TwoFactorChallengePayload>(
        challengeToken,
        {
          secret: this.config.get<string>('JWT_ACCESS_SECRET'),
        },
      );
    } catch {
      throw new UnauthorizedException(
        'Phiên xác thực 2FA không hợp lệ hoặc đã hết hạn',
      );
    }
    if (payload.purpose !== TWO_FACTOR_PURPOSE || !payload.sub) {
      throw new UnauthorizedException(
        'Phiên xác thực 2FA không hợp lệ hoặc đã hết hạn',
      );
    }

    const user = await this.users.findOneWithSecrets(payload.sub);
    if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
      throw new UnauthorizedException(
        'Phiên xác thực 2FA không hợp lệ hoặc đã hết hạn',
      );
    }

    const contextPropertyId =
      user.role === ROLE.ADMIN ? payload.pid : user.propertyId;
    const property = contextPropertyId
      ? await this.properties.findById(contextPropertyId)
      : null;
    this.assertCanAuthenticate(
      user,
      user.role === ROLE.ADMIN ? null : property,
    );
    // Failed TOTP codes count towards the same temporary lock as failed passwords
    if (isTemporarilyLocked(user)) {
      throw new ForbiddenException(this.temporaryLockMessage(user));
    }

    if (!this.verifyTotp(user.twoFactorSecret, code)) {
      await this.users.handleFailedLogin(user.id);
      await this.users.logAction(user.id, 'LOGIN_2FA_FAIL', ipAddress, {
        reason: 'Invalid 2FA code',
      });
      throw new UnauthorizedException('Mã xác thực không đúng');
    }

    await this.users.resetFailedLogin(user.id);
    return this.completeLogin(
      user,
      property,
      ipAddress,
      property?.slug ?? undefined,
    );
  }

  async refreshTokens(refreshToken: string) {
    if (!refreshToken) throw new ForbiddenException('Refresh token required');

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new ForbiddenException('Invalid refresh token');
    }

    const user = await this.users.findOneWithSecrets(payload.sub);
    if (!user || !user.hashedRefreshToken) {
      throw new ForbiddenException('Invalid refresh token');
    }
    const match = await bcrypt.compare(refreshToken, user.hashedRefreshToken);
    if (!match) throw new ForbiddenException('Invalid refresh token');
    const validAfter = sessionsValidAfterSeconds(user);
    if (validAfter && (payload.iat ?? 0) < validAfter) {
      throw new ForbiddenException('Session was revoked');
    }

    const property =
      user.role !== ROLE.ADMIN && user.propertyId
        ? await this.properties.findById(user.propertyId)
        : null;
    this.assertCanAuthenticate(user, property);

    const tokens = await this.generateTokens(
      user.id,
      user.role,
      user.role === ROLE.ADMIN
        ? payload.propertyId
        : (user.propertyId ?? undefined),
      user.name,
    );
    const newRefreshHash = await bcrypt.hash(tokens.refreshToken, 10);
    const rotated = await this.users.rotateRefreshToken(
      user.id,
      user.hashedRefreshToken,
      newRefreshHash,
    );
    // A logout / password change / revocation landed while we were hashing: don't resurrect it
    if (!rotated) throw new ForbiddenException('Session was revoked');
    return tokens;
  }

  /**
   * Works without a valid access token: the refresh token (even if expired) identifies the session
   * to revoke; a still-valid access token is used as a fallback.
   */
  async logout(tokens: { refreshToken?: string; accessToken?: string }) {
    const userId = await this.resolveLogoutUserId(tokens);
    if (userId) {
      await this.users.setHashedRefreshToken(userId, null);
      await this.users.logAction(userId, 'LOGOUT');
    }
    return { success: true };
  }

  async googleLogin(googleProfile: GoogleLoginProfile): Promise<LoginResult> {
    if (!googleProfile.emailVerified) {
      throw new UnauthorizedException('Email Google chưa được xác minh');
    }
    const user = await this.users.createOrUpdateGoogleUser(googleProfile);
    const property = user.propertyId
      ? await this.properties.findById(user.propertyId)
      : null;
    this.assertCanAuthenticate(
      user,
      user.role === ROLE.ADMIN ? null : property,
    );

    const sessionProperty = user.role === ROLE.ADMIN ? null : property;
    if (user.twoFactorEnabled) {
      return this.createTwoFactorChallenge(user, sessionProperty);
    }
    return this.completeLogin(
      user,
      sessionProperty,
      undefined,
      sessionProperty?.slug ?? undefined,
    );
  }

  async verifyGoogleToken(idToken: string): Promise<LoginResult> {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (!clientId || clientId === 'your_google_client_id_here') {
      throw new UnauthorizedException(
        'Google authentication is not configured',
      );
    }

    const client = new OAuth2Client(clientId);

    let payload: TokenPayload | undefined;
    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: clientId,
      });
      payload = ticket.getPayload();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new UnauthorizedException(
        'Failed to verify Google token: ' + message,
      );
    }
    if (!payload) {
      throw new UnauthorizedException('Invalid Google token');
    }

    return this.googleLogin({
      googleId: payload.sub,
      email: payload.email || '',
      emailVerified: payload.email_verified === true,
      firstName: payload.given_name || '',
      lastName: payload.family_name || '',
      picture: payload.picture,
    });
  }

  private async completeLogin(
    user: User,
    property: Property | null,
    ipAddress?: string,
    hotelSlug?: string,
  ): Promise<SessionResult> {
    const propertyId =
      user.role === ROLE.ADMIN ? property?.id : (user.propertyId ?? undefined);
    const tokens = await this.generateTokens(
      user.id,
      user.role,
      propertyId,
      user.name,
    );
    const refreshHash = await bcrypt.hash(tokens.refreshToken, 10);
    await this.users.setHashedRefreshToken(user.id, refreshHash);

    await this.users.logAction(user.id, 'LOGIN_SUCCESS', ipAddress, {
      role: user.role,
      hotelSlug,
    });

    const safe = this.stripSensitive(user);
    return {
      user: {
        ...safe,
        propertyId: propertyId ?? null,
        propertyName: property ? property.name : 'System Administration',
        propertySlug: property ? property.slug : 'admin',
      },
      ...tokens,
    };
  }

  private async createTwoFactorChallenge(
    user: User,
    property: Property | null,
  ): Promise<TwoFactorRequiredResult> {
    const challenge: TwoFactorChallengePayload = {
      sub: user.id,
      purpose: TWO_FACTOR_PURPOSE,
      ...(user.role === ROLE.ADMIN && property ? { pid: property.id } : {}),
    };
    const challengeToken = await this.jwt.signAsync(challenge, {
      secret: this.config.get<string>('JWT_ACCESS_SECRET'),
      expiresIn: TWO_FACTOR_CHALLENGE_TTL,
    });
    return { requires2FA: true, challengeToken };
  }

  /**
   * Same rules as JwtStrategy: no tokens for locked accounts or users of inactive properties. The
   * temporary failed-login lock is checked by the password / TOTP steps only, so it can't be used
   * to cut a user off from refreshing a session they already hold.
   */
  private assertCanAuthenticate(user: User, property: Property | null) {
    if (user.role !== ROLE.ADMIN && user.propertyId) {
      if (!property || property.id !== user.propertyId) {
        throw new ForbiddenException(
          'Không tìm thấy khách sạn của tài khoản này',
        );
      }
      if (property.status === 'pending') {
        throw new ForbiddenException(
          'Tài khoản đang chờ quản trị viên phê duyệt. Vui lòng kiên nhẫn chờ đợi.',
        );
      }
      if (property.status === 'suspended') {
        throw new ForbiddenException(
          'Tài khoản khách sạn này đã bị đình chỉ. Vui lòng liên hệ hỗ trợ.',
        );
      }
      if (property.status === 'rejected') {
        throw new ForbiddenException(
          'Yêu cầu đăng ký đã bị từ chối. Vui lòng liên hệ hỗ trợ để biết thêm chi tiết.',
        );
      }
    }
    if (user.isLocked) {
      throw new ForbiddenException(
        'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.',
      );
    }
  }

  private temporaryLockMessage(user: User) {
    const remainingMs = user.lockedUntil
      ? new Date(user.lockedUntil).getTime() - Date.now()
      : 0;
    const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
    return `Tài khoản tạm thời bị khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau ${minutes} phút.`;
  }

  private async resolveLogoutUserId(tokens: {
    refreshToken?: string;
    accessToken?: string;
  }): Promise<string | undefined> {
    if (tokens.refreshToken) {
      try {
        const payload = await this.jwt.verifyAsync<JwtPayload>(
          tokens.refreshToken,
          {
            secret: this.config.get<string>('JWT_REFRESH_SECRET'),
            ignoreExpiration: true,
          },
        );
        const user = await this.users.findOneWithSecrets(payload.sub);
        if (
          user?.hashedRefreshToken &&
          (await bcrypt.compare(tokens.refreshToken, user.hashedRefreshToken))
        ) {
          return user.id;
        }
      } catch {
        // fall through to the access token
      }
    }
    if (tokens.accessToken) {
      try {
        const payload = await this.jwt.verifyAsync<JwtPayload>(
          tokens.accessToken,
          {
            secret: this.config.get<string>('JWT_ACCESS_SECRET'),
          },
        );
        if (payload.sub && !payload.purpose) return payload.sub;
      } catch {
        // invalid or expired: nothing to revoke
      }
    }
    return undefined;
  }

  private async generateTokens(
    sub: string,
    role: ROLE,
    propertyId?: string,
    name?: string,
  ) {
    const accessSecret = this.config.get<string>('JWT_ACCESS_SECRET');
    const refreshSecret = this.config.get<string>('JWT_REFRESH_SECRET');
    const accessExpiresIn = this.config.get<string>(
      'JWT_ACCESS_EXPIRES',
      '25h',
    );
    const refreshExpiresIn = this.config.get<string>(
      'JWT_REFRESH_EXPIRES',
      '90d',
    );
    const payload = { sub, role, propertyId, name };
    /* eslint-disable @typescript-eslint/no-unsafe-assignment */
    const accessToken = await this.jwt.signAsync(payload, {
      secret: accessSecret,
      expiresIn: accessExpiresIn as any,
    });
    const refreshToken = await this.jwt.signAsync(payload, {
      secret: refreshSecret,
      expiresIn: refreshExpiresIn as any,
    });
    /* eslint-enable @typescript-eslint/no-unsafe-assignment */
    return { accessToken, refreshToken };
  }

  // ── 2FA ──────────────────────────────────────────────────────────────
  async generate2FASecret(userId: string) {
    const user = await this.users.findOneWithSecrets(userId);
    if (!user) throw new UnauthorizedException();
    // Re-generating would silently replace the active secret without proving possession of it
    if (user.twoFactorEnabled) {
      throw new BadRequestException(
        '2FA đang được bật. Hãy tắt 2FA (bằng mã hiện tại) trước khi tạo mã mới.',
      );
    }

    const secretObj = speakeasy.generateSecret({
      name: `HotelPro (${user.phone ?? user.email ?? userId})`,
      length: 20,
    });

    const qrDataUrl = await QRCode.toDataURL(secretObj.otpauth_url!);
    await this.users.update2FASecret(userId, secretObj.base32);

    return { secret: secretObj.base32, qrDataUrl };
  }

  async enable2FA(userId: string, token: string) {
    const user = await this.users.findOneWithSecrets(userId);
    if (!user?.twoFactorSecret) {
      throw new BadRequestException(
        '2FA secret not generated. Call /auth/2fa/generate first.',
      );
    }
    if (!this.verifyTotp(user.twoFactorSecret, token)) {
      throw new BadRequestException('Invalid 2FA code');
    }

    await this.users.set2FAEnabled(userId, true);
    return { success: true };
  }

  async disable2FA(userId: string, token: string) {
    const user = await this.users.findOneWithSecrets(userId);
    if (!user?.twoFactorEnabled || !user.twoFactorSecret) {
      throw new BadRequestException('2FA is not enabled');
    }
    if (!this.verifyTotp(user.twoFactorSecret, token)) {
      throw new BadRequestException('Invalid 2FA code');
    }

    await this.users.set2FAEnabled(userId, false);
    await this.users.update2FASecret(userId, null);
    return { success: true };
  }

  async verify2FAToken(userId: string, token: string): Promise<boolean> {
    const user = await this.users.findOneWithSecrets(userId);
    if (!user?.twoFactorEnabled || !user.twoFactorSecret) return false;
    return this.verifyTotp(user.twoFactorSecret, token);
  }

  private verifyTotp(secret: string, token: unknown): boolean {
    if (typeof token !== 'string' || !/^\d{6}$/.test(token)) return false;
    return speakeasy.totp.verify({
      secret,
      encoding: 'base32',
      token,
      window: 1,
    });
  }

  private stripSensitive(user: Record<string, any>) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, hashedRefreshToken, twoFactorSecret, ...rest } = user;
    return rest;
  }
}
