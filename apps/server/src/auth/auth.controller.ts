import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
  Request as NestRequest,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
  ApiOperation,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthService, LoginResult } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleSignInDto } from './dto/google-signin.dto';
import { TwoFactorLoginDto } from './dto/two-factor-login.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { GoogleAuthGuard } from './guards/google-auth.guard';
import { cookieTokenExtractor } from './strategies/jwt.strategy';
import { Request, Response, CookieOptions } from 'express';
import { ConfigService } from '@nestjs/config';

interface GoogleProfile {
  googleId: string;
  email: string;
  emailVerified?: boolean;
  firstName: string;
  lastName: string;
  picture?: string;
}

const PER_MINUTE = 60_000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) { }

  private parseDurationMs(str: string, defaultMs: number): number {
    if (str.endsWith('h')) return parseInt(str) * 60 * 60 * 1000;
    if (str.endsWith('d')) return parseInt(str) * 24 * 60 * 60 * 1000;
    if (str.endsWith('m')) return parseInt(str) * 60 * 1000;
    if (str.endsWith('s')) return parseInt(str) * 1000;
    return defaultMs;
  }

  private baseCookieOptions(): CookieOptions {
    const secureCookie = this.config.get<string>('COOKIE_SECURE', 'true') === 'true';
    const sameSiteMode = secureCookie ? (this.config.get<string>('COOKIE_SAMESITE', 'none') as 'lax' | 'none' | 'strict') : 'lax';
    return { httpOnly: true, secure: secureCookie, sameSite: sameSiteMode, path: '/' };
  }

  private setTokenCookie(res: Response, accessToken: string) {
    const expiresInStr = this.config.get<string>('JWT_ACCESS_EXPIRES', '25h');
    const maxAge = this.parseDurationMs(expiresInStr, 25 * 60 * 60 * 1000);
    res.cookie('accessToken', accessToken, { ...this.baseCookieOptions(), maxAge });
  }

  private setRefreshTokenCookie(res: Response, refreshToken: string) {
    const expiresInStr = this.config.get<string>('JWT_REFRESH_EXPIRES', '90d');
    const maxAge = this.parseDurationMs(expiresInStr, 90 * 24 * 60 * 60 * 1000);
    res.cookie('refreshToken', refreshToken, { ...this.baseCookieOptions(), maxAge });
  }

  /** Sets the session cookies, unless the login still needs its 2FA step. */
  private respondWithSession(res: Response, result: LoginResult) {
    if ('requires2FA' in result) {
      return { requires2FA: true, challengeToken: result.challengeToken };
    }
    const { accessToken, refreshToken, ...rest } = result;
    this.setTokenCookie(res, accessToken);
    this.setRefreshTokenCookie(res, refreshToken);
    return rest;
  }

  private clientIp(req: Request): string | undefined {
    // trust proxy is configured in main.ts, so req.ip is the real client address
    return req.ip || req.socket?.remoteAddress;
  }

  @Post('register')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: PER_MINUTE } })
  @ApiOperation({
    summary: 'Đăng ký tài khoản mới',
    description:
      'Tạo khách sạn (trạng thái pending) và tài khoản chủ khách sạn. Không cấp token cho tới khi quản trị viên phê duyệt.',
  })
  @ApiCreatedResponse({ description: 'Registration pending approval' })
  @ApiBadRequestResponse({
    description: 'Email already exists or invalid data',
  })
  async register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: PER_MINUTE } })
  @ApiOperation({
    summary: 'Đăng nhập',
    description:
      'Đăng nhập bằng hotelSlug + username + password. Đặt cookie accessToken/refreshToken. ' +
      'Nếu tài khoản bật 2FA: KHÔNG đặt cookie mà trả về { requires2FA: true, challengeToken } — gọi tiếp POST /auth/2fa/login.',
  })
  @ApiOkResponse({ description: 'User authenticated, or { requires2FA, challengeToken }' })
  @ApiUnauthorizedResponse({ description: 'Invalid credentials' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(dto, this.clientIp(req));
    return this.respondWithSession(res, result);
  }

  @Post('2fa/login')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: PER_MINUTE } })
  @ApiOperation({
    summary: 'Hoàn tất đăng nhập 2FA',
    description:
      'Nhận challengeToken (từ POST /auth/login) và mã TOTP. Đặt cookie và trả về payload giống đăng nhập thường.',
  })
  @ApiBody({ type: TwoFactorLoginDto })
  @ApiOkResponse({ description: 'User authenticated' })
  @ApiUnauthorizedResponse({ description: 'Invalid/expired challenge or wrong code' })
  async loginWithTwoFactor(
    @Body() dto: TwoFactorLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.loginWithTwoFactor(dto.challengeToken, dto.code, this.clientIp(req));
    return this.respondWithSession(res, result);
  }

  @Get('google')
  @UseGuards(GoogleAuthGuard)
  @ApiOperation({
    summary: 'Đăng nhập Google (Web)',
    description:
      'Redirect đến trang đăng nhập Google OAuth. Dành cho web browser.',
  })
  @ApiOkResponse({ description: 'Redirects to Google OAuth' })
  async googleAuth() {
    // Guard redirects to Google
  }

  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  @ApiOperation({
    summary: 'Google OAuth callback',
    description:
      'Endpoint nhận callback từ Google sau khi user đăng nhập thành công. Tạo/update user và trả về tokens.',
  })
  @ApiOkResponse({ description: 'Google OAuth callback, returns tokens' })
  async googleAuthCallback(
    @Req() req: Request & { user?: GoogleProfile },
    @Res({ passthrough: true }) res: Response,
  ) {
    const googleUser = req.user;
    if (!googleUser) {
      throw new UnauthorizedException('Google user not found in request');
    }
    const result = await this.auth.googleLogin({
      googleId: googleUser.googleId,
      email: googleUser.email,
      emailVerified: googleUser.emailVerified === true,
      firstName: googleUser.firstName,
      lastName: googleUser.lastName,
      picture: googleUser.picture,
    });
    return this.respondWithSession(res, result);
  }

  @Post('google/mobile')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: PER_MINUTE } })
  @ApiOperation({
    summary: 'Đăng nhập Google (Mobile)',
    description:
      'Xác thực Google ID Token từ mobile app (React Native, Flutter). Client gửi idToken sau khi đăng nhập với Google SDK.',
  })
  @ApiCreatedResponse({
    description: 'Authenticate with Google ID Token from mobile app',
  })
  @ApiBadRequestResponse({ description: 'Invalid Google ID Token' })
  @ApiBody({ type: GoogleSignInDto })
  async googleMobileAuth(
    @Body() dto: GoogleSignInDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.verifyGoogleToken(dto.idToken);
    return this.respondWithSession(res, result);
  }

  @Post('refresh')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: PER_MINUTE } })
  @ApiOperation({
    summary: 'Làm mới access token',
    description:
      'Đọc refresh token từ httpOnly cookie hoặc body. Trả về access token & refresh token mới.',
  })
  @ApiBody({
    schema: { properties: { refreshToken: { type: 'string' } } },
    required: false,
  })
  @ApiOkResponse({ description: 'New access & refresh tokens' })
  @ApiUnauthorizedResponse({ description: 'Invalid or expired refresh token' })
  async refresh(
    @Req() req: Request,
    @Body('refreshToken') bodyRefreshToken: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Prefer cookie, fall back to request body for backward-compat / mobile clients
    const cookieRefreshToken = (req as Request & { cookies?: Record<string, string> }).cookies
      ?.['refreshToken'];
    const token = cookieRefreshToken || bodyRefreshToken;
    const { accessToken, refreshToken, ...rest } =
      await this.auth.refreshTokens(token as string);
    this.setTokenCookie(res, accessToken);
    this.setRefreshTokenCookie(res, refreshToken);
    return rest;
  }

  @Post('logout')
  @ApiOperation({
    summary: 'Đăng xuất',
    description:
      'Thu hồi refresh token (đọc từ cookie/body, kể cả khi access token đã hết hạn) và xoá cả hai cookie.',
  })
  @ApiOkResponse({ description: 'User logged out (refresh token invalidated)' })
  async logout(
    @Req() req: Request,
    @Body('refreshToken') bodyRefreshToken: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    const refreshToken = cookies?.['refreshToken'] || (typeof bodyRefreshToken === 'string' ? bodyRefreshToken : undefined);
    const authHeader = req.headers.authorization;
    const accessToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7)
      : cookieTokenExtractor(req) ?? undefined;

    const result = await this.auth.logout({ refreshToken, accessToken });
    const cookieOptions = this.baseCookieOptions();
    res.clearCookie('accessToken', cookieOptions);
    res.clearCookie('refreshToken', cookieOptions);
    return result;
  }

  // ── 2FA ────────────────────────────────────────────────────────────────────

  @Post('2fa/generate')
  @ApiBearerAuth()
  @UseGuards(ThrottlerGuard, JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: PER_MINUTE } })
  @ApiOperation({ summary: 'Generate 2FA secret and QR code (refused while 2FA is enabled)' })
  generate2FA(@NestRequest() req: any) {
    return this.auth.generate2FASecret(req.user.id);
  }

  @Post('2fa/enable')
  @ApiBearerAuth()
  @UseGuards(ThrottlerGuard, JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: PER_MINUTE } })
  @ApiOperation({ summary: 'Enable 2FA by verifying the first TOTP code' })
  @ApiBody({ schema: { properties: { token: { type: 'string' } } } })
  enable2FA(@NestRequest() req: any, @Body('token') token: string) {
    return this.auth.enable2FA(req.user.id, token);
  }

  @Post('2fa/disable')
  @ApiBearerAuth()
  @UseGuards(ThrottlerGuard, JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: PER_MINUTE } })
  @ApiOperation({ summary: 'Disable 2FA' })
  @ApiBody({ schema: { properties: { token: { type: 'string' } } } })
  disable2FA(@NestRequest() req: any, @Body('token') token: string) {
    return this.auth.disable2FA(req.user.id, token);
  }

  @Post('2fa/verify')
  @ApiBearerAuth()
  @UseGuards(ThrottlerGuard, JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: PER_MINUTE } })
  @ApiOperation({ summary: 'Verify a TOTP code' })
  @ApiBody({ schema: { properties: { token: { type: 'string' } } } })
  async verify2FA(@NestRequest() req: any, @Body('token') token: string) {
    const valid = await this.auth.verify2FAToken(req.user.id, token);
    return { valid };
  }
}
