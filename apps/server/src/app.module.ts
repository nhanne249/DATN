import './database/pg-setup';
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from '@nestjs/cache-manager';
import { ThrottlerModule } from '@nestjs/throttler';
import { createMaintainedDataSource } from './database/schema-maintenance';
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
import { AssetModule } from './asset/asset.module';
import { AiChatModule } from './ai-chat/ai-chat.module';
import { AssetSchema } from './asset/entities/asset-schema.entity';
import { RoomAsset } from './asset/entities/room-asset.entity';
import { PropertyAccessGuard } from './auth/guards/property-access.guard';
import { KeepAliveSignal } from './keepalive/keepalive-signal.entity';
import { SeedService } from './seed-startup.service';
import { Property } from './property/entities/property.entity';
import { User } from './user/entities/user.entity';
import { RoomType } from './room/entities/room-type.entity';
import { Room } from './room/entities/room.entity';
import { Service } from './booking/entities/service.entity';
import { Guest } from './guest/entities/guest.entity';
import { Booking } from './booking/entities/booking.entity';
import { BookingRoom } from './booking/entities/booking-room.entity';
import { Payment } from './booking/entities/payment.entity';
import { ServiceUsage } from './booking/entities/service-usage.entity';
import { Expense } from './finance/entities/expense.entity';
import { Task } from './task/entities/task.entity';
import { BookingSource } from './settings/entities/booking-source.entity';
import { PaymentMethod as PaymentMethodEntity } from './settings/entities/payment-method.entity';
import { BankAccount } from './settings/entities/bank-account.entity';
import { Label } from './settings/entities/label.entity';
import { Category } from './settings/entities/category.entity';
import { OtaChannel } from './ota/entities/ota-channel.entity';
import { OtaMapping } from './ota/entities/ota-mapping.entity';
import { SyncLog } from './ota/entities/sync-log.entity';
import { MinibarItem } from './minibar/entities/minibar-item.entity';
import { LaundryOrder } from './laundry/entities/laundry-order.entity';
import { LaundryOrderItem } from './laundry/entities/laundry-order-item.entity';
import { InventoryItem } from './inventory/entities/inventory-item.entity';
import { Vehicle } from './rental/entities/vehicle.entity';
import { VehicleRental } from './rental/entities/vehicle-rental.entity';
import { WebsiteConfig } from './website/entities/website-config.entity';
import { PrintTemplate } from './settings/entities/print-template.entity';
import * as fs from 'fs';
import { resolveUploadRoot } from './media/upload-root';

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
    ConfigModule.forRoot({ isGlobal: true }),
    // Async so UPLOAD_DIR from .env is visible: MediaService writes to the same folder
    ServeStaticModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          rootPath: resolveUploadRoot(config.get<string>('UPLOAD_DIR')),
          serveRoot: '/api/uploads',
          serveStaticOptions: {
            // Uploads share the API origin: never let a served file be sniffed or run as a page
            setHeaders: (res: { setHeader: (name: string, value: string) => void }) => {
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
            },
          },
        },
      ],
    }),
    CacheModule.register({ isGlobal: true, ttl: 60000, max: 500 }),
    // Not applied globally — sensitive routes opt in with @UseGuards(ThrottlerGuard) + @Throttle()
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 60 }]),
    TypeOrmModule.forFeature([
      KeepAliveSignal, Property, User, RoomType, Room, Service, Guest,
      Booking, BookingRoom, Payment, ServiceUsage, Expense, Task,
      BookingSource, PaymentMethodEntity, BankAccount, Label, Category,
      OtaChannel, OtaMapping, SyncLog, MinibarItem,
      LaundryOrder, LaundryOrderItem, InventoryItem,
      Vehicle, VehicleRental, WebsiteConfig, PrintTemplate,
      AssetSchema, RoomAsset,
    ]),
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
          // No migrations yet: schema sync is on by default outside production and can be
          // forced explicitly with DB_SYNCHRONIZE=true|false.
          synchronize: config.get<string>('DB_SYNCHRONIZE')
            ? config.get<string>('DB_SYNCHRONIZE') === 'true'
            : config.get<string>('NODE_ENV') !== 'production',
          ssl: resolveTypeOrmSslConfig(config),
          // Timestamps are stored as UTC wall time (see database/pg-setup.ts). Pin the session
          // time zone too, so DB-side defaults such as createdAt's now() are UTC as well instead
          // of following the database server's TimeZone setting (e.g. Asia/Bangkok locally).
          extra: { options: '-c timezone=UTC' },
        };
      },
      dataSourceFactory: async (options) => {
        if (!options) throw new Error('TypeORM options are missing');
        return createMaintainedDataSource(options);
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
    AssetModule,
    AiChatModule,
  ],
  controllers: [AppController],
  providers: [AppService, SeedService, PropertyAccessGuard],
})
export class AppModule { }
