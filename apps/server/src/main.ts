import { NestFactory } from '@nestjs/core';
import { TransformResponseInterceptor } from './common/interceptors/transform-response.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppModule } from './app.module';
import { Reflector } from '@nestjs/core';
import { AuditLogService } from './audit-log/audit-log.service';
import { AuditLogInterceptor } from './audit-log/interceptors/audit-log.interceptor';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ApiResponseDto } from './common/dto/api-response.dto';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

const parseTrustProxy = (value: string): boolean | number | string => {
  if (/^\d+$/.test(value)) return Number(value);
  if (value === 'true' || value === 'false') return value === 'true';
  return value; // e.g. 'loopback' or a comma separated list of subnets
};

async function bootstrap() {
  // rawBody: OTA webhook signatures are verified against the exact request bytes
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  app.setGlobalPrefix('api');
  app.use(cookieParser());  // Enable req.cookies parsing (needed for httpOnly refresh token)

  const configService = app.get(ConfigService);

  // Behind a load balancer / the Next.js proxy, so req.ip (used by rate limiting) is the client IP
  app.set('trust proxy', parseTrustProxy(configService.get<string>('TRUST_PROXY', '1')));

  // CORS configuration
  const rawOrigins = configService.get<string>('CORS_ORIGINS', '');
  const originList = rawOrigins
    .split(',')
    .map((o) => o.trim())
    .filter((o) => !!o);

  const allowedOrigins = [...new Set([
    ...originList,
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:3002',
    'https://client--hotel-management--tcw4z7q4ynpm.code.run',
    'https://server--hotel-management--tcw4z7q4ynpm.code.run',
  ])];

  const isAllowedOrigin = (origin: string) => {
    return allowedOrigins.some((allowedOrigin) => {
      if (allowedOrigin === '*') return true;
      if (allowedOrigin === origin) return true;
      if (allowedOrigin.includes('*')) {
        const escaped = allowedOrigin.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
        const pattern = new RegExp(`^${escaped}$`);
        return pattern.test(origin);
      }
      return false;
    });
  };

  console.log('CORS Origins configured:', allowedOrigins);

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (isAllowedOrigin(origin)) {
        callback(null, true);
        return;
      }

      console.warn('CORS rejected origin:', origin);
      callback(null, false);
    },
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: 'Content-Type, Accept, Authorization, X-Requested-With',
  });

  // CSRF protection. Auth uses cookies, and a disallowed CORS origin only hides the response —
  // the request itself still runs. Browsers always send Origin on cross-site unsafe requests;
  // requests without one (server-to-server, OTA webhooks, curl) can't be CSRF and pass through.
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  const isSameHost = (origin: string, req: Request) => {
    const forwardedHost = req.headers['x-forwarded-host'];
    const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost)?.split(',')[0].trim()
      || req.headers.host;
    try {
      return !!host && new URL(origin).host === host;
    } catch {
      return false;
    }
  };
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (!origin || safeMethods.has(req.method) || isAllowedOrigin(origin) || isSameHost(origin, req)) {
      next();
      return;
    }
    console.warn('Blocked cross-origin request from:', origin);
    res.status(403).json({ error: true, message: 'Origin not allowed', data: null });
  });

  // Global validation pipe
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));

  // Global response shaping & error handling
  app.useGlobalInterceptors(
    new TransformResponseInterceptor(),
    new AuditLogInterceptor(app.get(Reflector), app.get(AuditLogService)),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  // Swagger configuration (SWAGGER_ENABLED=false hides the API docs, e.g. on a public deployment)
  if (configService.get<string>('SWAGGER_ENABLED', 'true') !== 'false') {
    const swaggerTitle = configService.get<string>('SWAGGER_TITLE', 'API');
    const swaggerDesc = configService.get<string>(
      'SWAGGER_DESCRIPTION',
      'API Documentation',
    );
    const swaggerVersion = configService.get<string>('SWAGGER_VERSION', '1.0');

    const swaggerConfig = new DocumentBuilder()
      .setTitle(swaggerTitle)
      .setDescription(swaggerDesc)
      .setVersion(swaggerVersion)
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig, {
      extraModels: [ApiResponseDto],
    });
    // Serve Swagger at root (no prefix). Note: This will override any existing GET '/' route.
    const swaggerPath = '';
    SwaggerModule.setup(swaggerPath, app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  const port = configService.get<number>('PORT') || 3000;
  await app.listen(port);
  // Optional: log the URL for convenience
  console.log(`Server running on http://localhost:${port}`);
  if (configService.get<string>('SWAGGER_ENABLED', 'true') !== 'false') {
    console.log(`Swagger docs available at http://localhost:${port}/`);
  }
}
bootstrap().catch((err) => {
  console.error('Failed to bootstrap application', err);
  process.exit(1);
});
