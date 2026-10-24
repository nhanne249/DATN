import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DataSource } from 'typeorm';
import { UserService } from './user/user.service';
import { PermissionService } from './permission/permission.service';
import { ROLE } from './user/enum/role';
import { seedDemoData } from './seed-demo';
import { resolveInitialAdminPassword } from './auth/initial-admin-password';

async function bootstrap() {
  // AppModule's ConfigModule has loaded .env by now, so NODE_ENV from the env file is visible too
  if (process.env.NODE_ENV === 'production' && process.env.DB_INIT_FORCE !== 'true') {
    console.error(
      '❌ [DB-INIT] Refusing to run with NODE_ENV=production: this DROPS the entire database. ' +
      'Set DB_INIT_FORCE=true if you really mean it.',
    );
    process.exit(1);
  }

  console.log('🔄 [DB-INIT] Starting database initialization...');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const ds = app.get(DataSource);
  const userService = app.get(UserService);
  const permissionService = app.get(PermissionService);

  try {
    console.log('🗑️ [DB-INIT] Dropping all tables...');
    await ds.dropDatabase();
    console.log('✅ [DB-INIT] Database cleared.');

    console.log('🛠️ [DB-INIT] Re-synchronizing schema...');
    await ds.synchronize();
    console.log('✅ [DB-INIT] Schema synchronized.');

    console.log('🔑 [DB-INIT] Seeding system permissions catalog...');
    await permissionService.onModuleInit();
    console.log('✅ [DB-INIT] Permissions catalog seeded.');

    console.log('👤 [DB-INIT] Creating super admin account (username: admin)...');
    const phone = '+84999999999';
    const name = 'Super Admin';
    const { password, generated } = resolveInitialAdminPassword(process.env.SEED_ADMIN_PASSWORD);

    // Verify if it already exists (should not, since we just dropped db)
    let adminUser = await userService.findByPhone(phone);
    if (!adminUser) {
      await userService.create({ username: 'admin', phone, name, password }, ROLE.ADMIN);
      console.log('✅ [DB-INIT] Admin account created successfully.');
      if (generated) {
        console.warn(`⚠️ [DB-INIT] Generated admin password (shown once, change it after login): ${password}`);
      }
    } else {
      console.log('ℹ️ [DB-INIT] Admin account already exists.');
    }

    console.log('🌱 [DB-INIT] Seeding demo mock data...');
    await seedDemoData(ds, permissionService);
    console.log('🎉 [DB-INIT] Demo mock data seeded successfully.');

  } catch (error) {
    console.error('❌ [DB-INIT] Error during database initialization:', error);
    process.exit(1);
  } finally {
    await app.close();
    console.log('🔌 [DB-INIT] Application context closed.');
  }
}

bootstrap().catch((err) => {
  console.error('❌ [DB-INIT] Fatal error:', err);
  process.exit(1);
});
