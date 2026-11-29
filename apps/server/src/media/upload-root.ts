import * as path from 'path';
import { tmpdir } from 'os';

/**
 * Absolute upload directory: UPLOAD_DIR (real environment or .env), else a temp folder.
 * Resolve it lazily — after ConfigModule has loaded .env — so the folder MediaService writes to
 * and the folder ServeStatic serves from are always the same.
 */
export function resolveUploadRoot(configured?: string): string {
  const dir = (configured ?? process.env.UPLOAD_DIR)?.trim();
  return path.resolve(dir || path.join(tmpdir(), 'hotel-management-uploads'));
}
