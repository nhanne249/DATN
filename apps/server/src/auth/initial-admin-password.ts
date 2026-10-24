import { randomBytes } from 'crypto';

export const DEV_ADMIN_PASSWORD = 'Admin123@';

/**
 * Password for a freshly created super admin: the given env value if set, the well-known dev
 * password outside production, otherwise a random one (the caller must show it once).
 */
export function resolveInitialAdminPassword(envValue: string | undefined): {
  password: string;
  generated: boolean;
} {
  if (envValue) return { password: envValue, generated: false };
  if (process.env.NODE_ENV !== 'production') {
    return { password: DEV_ADMIN_PASSWORD, generated: false };
  }
  // Suffix guarantees the letter/digit/special-character rule used by the app
  return { password: `${randomBytes(18).toString('base64url')}a1!`, generated: true };
}
