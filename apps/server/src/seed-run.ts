import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

/**
 * Runs the startup seed (SeedService) once, without starting the HTTP server: `npm run seed`.
 * The seed fills the 'phuong-nam' demo property and recreates its bookings, payments, tasks and
 * laundry orders on every run, so it is not left on with SEED_ON_START in day-to-day dev.
 */
async function bootstrap() {
  process.env.SEED_ON_START = 'true';
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });
  await app.close();
}

bootstrap()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
