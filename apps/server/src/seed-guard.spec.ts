import {
  assertDemoSeedAllowed,
  DEMO_PROPERTY_SLUG,
  demoUserPassword,
  resolveSeedProperty,
} from './seed-guard';

describe('seed guard', () => {
  it('refuses demo data in production unless ALLOW_DEMO_SEED=true', () => {
    expect(() => assertDemoSeedAllowed({ NODE_ENV: 'production' })).toThrow(
      /ALLOW_DEMO_SEED/,
    );
    expect(() =>
      assertDemoSeedAllowed({
        NODE_ENV: 'production',
        ALLOW_DEMO_SEED: 'true',
      }),
    ).not.toThrow();
    expect(() =>
      assertDemoSeedAllowed({ NODE_ENV: 'development' }),
    ).not.toThrow();
  });

  it('refuses a non-local database unless SEED_CONFIRM (or DB_INIT_CONFIRM) names it', () => {
    const remote = {
      NODE_ENV: 'development',
      DB_HOST: 'db.example.com',
      DB_NAME: 'hotel',
    };
    expect(() => assertDemoSeedAllowed(remote)).toThrow(/non-local database/);
    expect(() =>
      assertDemoSeedAllowed({ ...remote, SEED_CONFIRM: 'other' }),
    ).toThrow(/non-local database/);
    expect(() =>
      assertDemoSeedAllowed({ ...remote, SEED_CONFIRM: 'hotel' }),
    ).not.toThrow();
    expect(() =>
      assertDemoSeedAllowed({ ...remote, DB_INIT_CONFIRM: 'hotel' }),
    ).not.toThrow();
    expect(() =>
      assertDemoSeedAllowed({ DB_HOST: 'localhost', DB_NAME: 'hotel' }),
    ).not.toThrow();
  });

  it('uses DEMO_USER_PASSWORD, and the well-known default only outside production', () => {
    expect(
      demoUserPassword('Dev123@', { DEMO_USER_PASSWORD: ' S3cret! ' }),
    ).toBe('S3cret!');
    expect(demoUserPassword('Dev123@', { NODE_ENV: 'development' })).toBe(
      'Dev123@',
    );
    expect(() =>
      demoUserPassword('Dev123@', { NODE_ENV: 'production' }),
    ).toThrow(/DEMO_USER_PASSWORD/);
  });

  describe('resolveSeedProperty', () => {
    const repo = {
      findOne: jest.fn(),
      create: jest.fn((value: object) => value),
      save: jest.fn((value: object) =>
        Promise.resolve({ id: 'new', ...value }),
      ),
    };
    beforeEach(() => jest.clearAllMocks());

    it('never falls back to the first property: finds or creates the demo one by slug', async () => {
      repo.findOne.mockResolvedValue(null);
      const result = await resolveSeedProperty(
        repo as any,
        { name: 'Demo' },
        {},
      );
      expect(repo.findOne).toHaveBeenCalledWith({
        where: { slug: DEMO_PROPERTY_SLUG },
      });
      expect(result).toMatchObject({ isDemo: true, created: true });
      expect(repo.save).toHaveBeenCalledWith({
        name: 'Demo',
        slug: DEMO_PROPERTY_SLUG,
      });
    });

    it('uses SEED_PROPERTY_ID as given and flags it as a real (non-demo) property', async () => {
      repo.findOne.mockResolvedValue({ id: 'hotel-1', slug: 'real-hotel' });
      const result = await resolveSeedProperty(
        repo as any,
        {},
        { SEED_PROPERTY_ID: 'hotel-1' },
      );
      expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'hotel-1' } });
      expect(result).toMatchObject({ isDemo: false, created: false });
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('fails on an unknown SEED_PROPERTY_ID instead of creating anything', async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(
        resolveSeedProperty(repo as any, {}, { SEED_PROPERTY_ID: 'missing' }),
      ).rejects.toThrow('does not exist');
      expect(repo.save).not.toHaveBeenCalled();
    });
  });
});
