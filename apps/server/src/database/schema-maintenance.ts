import { Logger } from '@nestjs/common';
import { DataSource, DataSourceOptions } from 'typeorm';

const logger = new Logger('SchemaMaintenance');

async function columnExists(ds: DataSource, table: string, column: string): Promise<boolean> {
  const rows: unknown[] = await ds.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
    [table, column],
  );
  return rows.length > 0;
}

/**
 * Data fixes that must run BEFORE synchronize: constraints added to entities would otherwise
 * fail to build on existing data and stop the app from booting.
 */
async function beforeSynchronize(ds: DataSource): Promise<void> {
  // bookings.bookingCode became unique — suffix older duplicates (oldest booking keeps its code)
  if (await columnExists(ds, 'bookings', 'bookingCode')) {
    // TypeORM returns [rows, affectedCount] for UPDATE statements on postgres
    const [, renamed]: [unknown[], number] = await ds.query(`
      UPDATE bookings b
         SET "bookingCode" = b."bookingCode" || '-' || upper(substr(replace(b.id::text, '-', ''), 1, 6))
        FROM (SELECT id, row_number() OVER (PARTITION BY "bookingCode" ORDER BY "createdAt", id) AS rn
                FROM bookings) d
       WHERE b.id = d.id AND d.rn > 1`);
    if (renamed) logger.warn(`Renamed ${renamed} duplicate booking code(s)`);
  }
}

/** One-off backfills for columns introduced after data already existed. Idempotent. */
async function afterSynchronize(ds: DataSource): Promise<void> {
  // Accounts locked by a property suspension/rejection before lockReason existed: tag them so
  // restoring the property unlocks them again.
  if (await columnExists(ds, 'users', 'lockReason')) {
    await ds.query(`
      UPDATE users u
         SET "lockReason" = CASE p.status
               WHEN 'suspended' THEN 'property_suspended'
               WHEN 'rejected' THEN 'property_rejected'
               ELSE 'pending_approval'
             END
        FROM properties p
       WHERE u."propertyId" = p.id
         AND u."isLocked" = true
         AND u."lockReason" IS NULL
         AND p.status IN ('suspended', 'rejected', 'pending')`);
  }
}

/** TypeORM dataSourceFactory: initialize, repair data, then run the (optional) schema sync. */
export async function createMaintainedDataSource(options: DataSourceOptions): Promise<DataSource> {
  const dataSource = new DataSource({ ...options, synchronize: false } as DataSourceOptions);
  await dataSource.initialize();
  if (options.synchronize) {
    await beforeSynchronize(dataSource);
    await dataSource.synchronize();
  }
  await afterSynchronize(dataSource);
  return dataSource;
}
