import { dropDatabaseRefusal, isLocalDbHost } from './db-init-guard';

describe('db-init guard', () => {
  it('treats only this machine as local', () => {
    expect(isLocalDbHost('localhost')).toBe(true);
    expect(isLocalDbHost(' 127.0.0.1 ')).toBe(true);
    expect(isLocalDbHost(undefined)).toBe(true);
    expect(isLocalDbHost('db.example.com')).toBe(false);
    expect(isLocalDbHost('10.0.0.5')).toBe(false);
  });

  it('lets a local dev database be wiped', () => {
    expect(
      dropDatabaseRefusal({
        NODE_ENV: 'development',
        DB_HOST: 'localhost',
        DB_NAME: 'hotel_pms',
      }),
    ).toBeUndefined();
  });

  it('refuses a remote database unless DB_INIT_CONFIRM names it', () => {
    const env = {
      NODE_ENV: 'development',
      DB_HOST: 'pg.remote.io',
      DB_NAME: 'hotel_pms',
    };
    expect(dropDatabaseRefusal(env)).toMatch(/DB_INIT_CONFIRM=hotel_pms/);
    expect(
      dropDatabaseRefusal({ ...env, DB_INIT_CONFIRM: 'other' }),
    ).toBeDefined();
    expect(
      dropDatabaseRefusal({ ...env, DB_INIT_CONFIRM: 'hotel_pms' }),
    ).toBeUndefined();
  });

  it('still needs DB_INIT_FORCE in production, even on localhost', () => {
    const env = {
      NODE_ENV: 'production',
      DB_HOST: 'localhost',
      DB_NAME: 'hotel_pms',
    };
    expect(dropDatabaseRefusal(env)).toMatch(/DB_INIT_FORCE/);
    expect(
      dropDatabaseRefusal({ ...env, DB_INIT_FORCE: 'true' }),
    ).toBeUndefined();
  });

  it('never accepts an empty confirmation for an unnamed remote database', () => {
    expect(
      dropDatabaseRefusal({ DB_HOST: 'pg.remote.io', DB_INIT_CONFIRM: '' }),
    ).toBeDefined();
  });
});
