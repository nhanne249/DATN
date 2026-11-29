import { Repository } from 'typeorm';
import { isLocalDbHost } from './db-init-guard';
import { Property } from './property/entities/property.entity';

/** Slug of the property the demo seeds create and fill — never someone's real hotel. */
export const DEMO_PROPERTY_SLUG = 'phuong-nam';

type Env = Record<string, string | undefined>;

/**
 * Why the demo seed must not run, or undefined when it may. It writes fake bookings, payments and
 * staff logins with well-known passwords, so:
 *  - NODE_ENV=production needs ALLOW_DEMO_SEED=true,
 *  - a non-local DB_HOST (a shared / remote database) needs SEED_CONFIRM — or DB_INIT_CONFIRM for
 *    db:init — set to the exact DB_NAME.
 */
export function demoSeedRefusal(env: Env = process.env): string | undefined {
  if (env.NODE_ENV === 'production' && env.ALLOW_DEMO_SEED !== 'true') {
    return (
      'Refusing to seed demo data with NODE_ENV=production (fake bookings, payments and staff ' +
      'logins). Set ALLOW_DEMO_SEED=true if you really mean it.'
    );
  }
  const dbName = env.DB_NAME?.trim();
  const confirmed =
    !!dbName &&
    (env.SEED_CONFIRM?.trim() === dbName ||
      env.DB_INIT_CONFIRM?.trim() === dbName);
  if (!isLocalDbHost(env.DB_HOST) && !confirmed) {
    return (
      `Refusing to seed demo data into the non-local database at DB_HOST=${env.DB_HOST} ` +
      '(fake bookings and staff logins with well-known passwords). Point DB_HOST at a local ' +
      'database, or set SEED_CONFIRM to the exact DB_NAME if you really mean it.'
    );
  }
  return undefined;
}

export function assertDemoSeedAllowed(env: Env = process.env): void {
  const refusal = demoSeedRefusal(env);
  if (refusal) throw new Error(refusal);
}

/**
 * Password for demo staff accounts: DEMO_USER_PASSWORD, else the well-known `devDefault` — which
 * is refused in production so a seeded production DB never has guessable logins.
 */
export function demoUserPassword(
  devDefault: string,
  env: Env = process.env,
): string {
  const configured = env.DEMO_USER_PASSWORD?.trim();
  if (configured) return configured;
  if (env.NODE_ENV === 'production') {
    throw new Error(
      'Set DEMO_USER_PASSWORD to seed demo staff accounts in production.',
    );
  }
  return devDefault;
}

/**
 * The property to seed: SEED_PROPERTY_ID when given (must exist), else the demo property found by
 * its slug — created with `defaults` when missing. Never "the first property in the database".
 * `isDemo` is false for an explicit SEED_PROPERTY_ID: callers must then leave its name, contact
 * details and settings untouched.
 */
export async function resolveSeedProperty(
  repo: Repository<Property>,
  defaults: Partial<Property>,
  env: Env = process.env,
): Promise<{ property: Property; isDemo: boolean; created: boolean }> {
  const explicitId = env.SEED_PROPERTY_ID?.trim();
  if (explicitId) {
    const property = await repo.findOne({ where: { id: explicitId } });
    if (!property)
      throw new Error(`SEED_PROPERTY_ID ${explicitId} does not exist.`);
    return {
      property,
      isDemo: property.slug === DEMO_PROPERTY_SLUG,
      created: false,
    };
  }
  const existing = await repo.findOne({ where: { slug: DEMO_PROPERTY_SLUG } });
  if (existing) return { property: existing, isDemo: true, created: false };
  const property = await repo.save(
    repo.create({ ...defaults, slug: DEMO_PROPERTY_SLUG }),
  );
  return { property, isDemo: true, created: true };
}
