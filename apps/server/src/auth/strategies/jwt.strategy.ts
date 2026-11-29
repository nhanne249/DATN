import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Repository } from 'typeorm';
import { ROLE } from '../../user/enum/role';
import { User } from '../../user/entities/user.entity';
import {
  isTokenRevoked,
  loadSessionUser,
  sessionBlockReason,
  sessionCacheKey,
  sessionsValidAfterSeconds,
} from '../session-user';

export interface JwtPayload {
  sub: string;
  role: ROLE;
  propertyId?: string;
  name?: string;
  /** Set on special-purpose tokens (e.g. the 2FA login challenge); those are never access tokens. */
  purpose?: string;
  iat?: number;
  exp?: number;
}

export interface RequestUser {
  id: string;
  role: ROLE;
  propertyId?: string;
  name?: string;
}

interface CachedSessionUser {
  id: string;
  role: ROLE;
  propertyId: string | null;
  name: string;
  /** Tokens issued (iat, seconds) before this are revoked */
  validAfter: number | null;
}

const SESSION_CACHE_TTL_MS = 30_000;
const logger = new Logger('JwtStrategy');

export const cookieTokenExtractor = (req: {
  headers?: { cookie?: string };
}): string | null => {
  const cookieHeader = req?.headers?.cookie;
  if (!cookieHeader) return null;

  const tokenPair = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('accessToken='));

  if (!tokenPair) return null;
  return decodeURIComponent(tokenPair.replace('accessToken=', ''));
};

/** Fails fast on missing JWT secrets and warns about weak configuration. */
export function assertJwtSecrets(config: ConfigService): {
  accessSecret: string;
  refreshSecret: string;
} {
  const accessSecret = config.get<string>('JWT_ACCESS_SECRET');
  if (!accessSecret) {
    throw new Error(
      'JWT_ACCESS_SECRET must be configured in environment variables',
    );
  }
  const refreshSecret = config.get<string>('JWT_REFRESH_SECRET');
  if (!refreshSecret) {
    throw new Error(
      'JWT_REFRESH_SECRET must be configured in environment variables',
    );
  }
  if (accessSecret.length < 32 || refreshSecret.length < 32) {
    logger.warn(
      'JWT_ACCESS_SECRET / JWT_REFRESH_SECRET should be at least 32 characters long',
    );
  }
  if (accessSecret === refreshSecret) {
    logger.warn(
      'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values',
    );
  }
  return { accessSecret, refreshSecret };
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {
    const { accessSecret } = assertJwtSecrets(config);
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        cookieTokenExtractor,
      ]),
      ignoreExpiration: false,
      secretOrKey: accessSecret,
    });
  }

  /** Re-checks the account on every request (cached briefly) so locks and suspensions end sessions. */
  async validate(payload: JwtPayload): Promise<RequestUser> {
    if (!payload?.sub || payload.purpose) {
      throw new UnauthorizedException('Invalid access token');
    }

    const cacheKey = sessionCacheKey(payload.sub);
    let state = await this.cache.get<CachedSessionUser>(cacheKey);
    if (!state) {
      const user = await loadSessionUser(this.userRepo, payload.sub);
      const blockReason = sessionBlockReason(user);
      if (!user || blockReason) {
        throw new UnauthorizedException(
          blockReason ?? 'Session is no longer valid',
        );
      }
      state = {
        id: user.id,
        role: user.role,
        propertyId: user.propertyId ?? null,
        name: user.name,
        validAfter: sessionsValidAfterSeconds(user),
      };
      // Only valid sessions are cached, so unlocking takes effect immediately
      await this.cache.set(cacheKey, state, SESSION_CACHE_TTL_MS);
    }

    // Entries cached before validAfter existed lack it: treat them as "nothing revoked"
    if (isTokenRevoked(state.validAfter ?? null, payload.iat)) {
      throw new UnauthorizedException('Session has been revoked');
    }

    return {
      id: state.id,
      role: state.role,
      // A system admin's property context is chosen per login and only lives in the token
      propertyId:
        state.role === ROLE.ADMIN
          ? payload.propertyId
          : (state.propertyId ?? undefined),
      name: state.name,
    };
  }
}
