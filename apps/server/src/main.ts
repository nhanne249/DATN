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

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.use(cookieParser());  // Enable req.cookies parsing (needed for httpOnly refresh token)

  const configService = app.get(ConfigService);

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

  // Global validation pipe
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));

  // Global response shaping & error handling
  app.useGlobalInterceptors(
    new TransformResponseInterceptor(),
    new AuditLogInterceptor(app.get(Reflector), app.get(AuditLogService)),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  // Swagger configuration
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

  const port = configService.get<number>('PORT') || 3000;
  await app.listen(port);
  // Optional: log the URL for convenience
  console.log(`Server running on http://localhost:${port}`);
  console.log(`Swagger docs available at http://localhost:${port}/`);
}
bootstrap().catch((err) => {
  console.error('Failed to bootstrap application', err);
  process.exit(1);
});
