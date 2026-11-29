/** Hosts treated as "this machine" — a database there is assumed to be a disposable dev DB. */
const LOCAL_DB_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '0.0.0.0',
  'host.docker.internal',
]);

export function isLocalDbHost(host: string | undefined): boolean {
  const value = (host ?? '').trim().toLowerCase();
  // An unset DB_HOST makes the pg driver connect to localhost
  return value === '' || LOCAL_DB_HOSTS.has(value);
}

/**
 * Why `db:init` (which DROPS every table) must not run, or undefined when it may.
 *  - NODE_ENV=production needs DB_INIT_FORCE=true (unchanged behaviour);
 *  - a non-local DB_HOST needs DB_INIT_CONFIRM set to the exact DB_NAME, so a `.env` that points at
 *    a remote/shared database can never be wiped by a casual `npm run db:init`.
 */
export function dropDatabaseRefusal(
  env: Record<string, string | undefined>,
): string | undefined {
  if (env.NODE_ENV === 'production' && env.DB_INIT_FORCE !== 'true') {
    return (
      'Refusing to run with NODE_ENV=production: this DROPS the entire database. ' +
      'Set DB_INIT_FORCE=true if you really mean it.'
    );
  }
  if (!isLocalDbHost(env.DB_HOST)) {
    const dbName = (env.DB_NAME ?? '').trim();
    const confirmed = !!dbName && env.DB_INIT_CONFIRM?.trim() === dbName;
    if (!confirmed) {
      return (
        `Refusing to DROP database "${dbName || '(DB_NAME unset)'}" on non-local host ` +
        `"${env.DB_HOST}". If you really want to wipe it, re-run with ` +
        `DB_INIT_CONFIRM=${dbName || '<DB_NAME>'}.`
      );
    }
  }
  return undefined;
}
