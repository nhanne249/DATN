import { types } from 'pg';

/**
 * Process-wide database conventions. Imported for its side effects at the top of
 * app.module.ts so it runs before TypeORM opens any connection (also covers the
 * db-init / seed scripts, which bootstrap AppModule).
 */

// Columns are `timestamp without time zone`; node-postgres writes and reads them in the
// process time zone. Pin it to UTC so stored values don't shift with the host machine.
process.env.TZ = 'UTC';

// numeric/decimal → number (pg returns strings by default, which turns `a + b` into
// string concatenation). VND amounts and stock quantities fit comfortably in a double.
types.setTypeParser(types.builtins.NUMERIC, (value: string) => parseFloat(value));

// int8 (COUNT(*), SUM over integer columns) → number
types.setTypeParser(types.builtins.INT8, (value: string) => parseInt(value, 10));
