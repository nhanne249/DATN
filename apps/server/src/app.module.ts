import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '@nestjs/cache-manager';
import { AuthModule } from './auth/auth.module';
import { UserModule } from './user/user.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { PropertyModule } from './property/property.module';
import { RoomModule } from './room/room.module';
import { GuestModule } from './guest/guest.module';
import { BookingModule } from './booking/booking.module';
import { TaskModule } from './task/task.module';
import { FinanceModule } from './finance/finance.module';
import { MinibarModule } from './minibar/minibar.module';
import { LaundryModule } from './laundry/laundry.module';
import { InventoryModule } from './inventory/inventory.module';
import { EventsModule } from './events/events.module';

import { join } from 'path';
import { ServeStaticModule } from '@nestjs/serve-static';
import { OtaModule } from './ota/ota.module';
import { SettingsModule } from './settings/settings.module';
import { RentalModule } from './rental/rental.module';
import { AutomationModule } from './automation/automation.module';
import { WebsiteModule } from './website/website.module';
import { MediaModule } from './media/media.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { PermissionModule } from './permission/permission.module';
import { AdminModule } from './admin/admin.module';
import { PropertyAccessGuard } from './auth/guards/property-access.guard';
import { KeepAliveSignal } from './keepalive/keepalive-signal.entity';
import { SeedService } from './seed-startup.service';
import * as fs from 'fs';
import { tmpdir } from 'os';

const UPLOAD_ROOT =
  process.env.UPLOAD_DIR || join(tmpdir(), 'hotel-management-uploads');

export const resolveTypeOrmSslConfig = (config: ConfigService) => {
  const sslEnabled = config.get<string>('DB_SSL') === 'true' || config.get<string>('DB_SSL') === '1';
  if (!sslEnabled) {
    return false;
  }

  const rejectUnauthorizedValue = config.get<string>('DB_SSL_REJECT_UNAUTHORIZED');
  const rejectUnauthorized = rejectUnauthorizedValue === 'true' || rejectUnauthorizedValue === '1';
  const caPath = config.get<string>('DB_SSL_CA_PATH');
  const ca = caPath ? fs.readFileSync(caPath).toString() : undefined;

  return {
    rejectUnauthorized,
    ...(ca ? { ca } : {}),
  };
};

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ServeStaticModule.forRoot({
      rootPath: UPLOAD_ROOT,
      serveRoot: '/api/uploads',
    }),
    ConfigModule.forRoot({ isGlobal: true }),
    CacheModule.register({ isGlobal: true, ttl: 60000, max: 500 }),
    TypeOrmModule.forFeature([KeepAliveSignal]),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        return {
          type: 'postgres',
          host: config.get<string>('DB_HOST'),
          port: config.get<number>('DB_PORT'),
          username: config.get<string>('DB_USERNAME'),
          password: config.get<string>('DB_PASSWORD'),
          database: config.get<string>('DB_NAME'),
          autoLoadEntities: true,
          synchronize: true, // Note: Set to false in production
          ssl: resolveTypeOrmSslConfig(config),
        };
      },
    }),
    AuthModule,
    UserModule,
    AuditLogModule,
    PropertyModule,
    RoomModule,
    GuestModule,
    BookingModule,
    TaskModule,
    FinanceModule,
    OtaModule,
    SettingsModule,
    RentalModule,
    AutomationModule,
    WebsiteModule,
    MediaModule,
    DashboardModule,
    EventsModule,
    MinibarModule,
    LaundryModule,
    InventoryModule,
    PermissionModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [AppService, SeedService, PropertyAccessGuard],
})
export class AppModule { }
