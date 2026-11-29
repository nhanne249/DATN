import * as path from 'path';
import { tmpdir } from 'os';
import { resolveUploadRoot } from './upload-root';

describe('resolveUploadRoot', () => {
  const original = process.env.UPLOAD_DIR;
  afterEach(() => {
    if (original === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = original;
  });

  it('prefers the configured value, then UPLOAD_DIR, then a temp folder', () => {
    process.env.UPLOAD_DIR = '/srv/uploads';
    expect(resolveUploadRoot('/data/media')).toBe(path.resolve('/data/media'));
    expect(resolveUploadRoot()).toBe(path.resolve('/srv/uploads'));
    delete process.env.UPLOAD_DIR;
    expect(resolveUploadRoot()).toBe(
      path.join(tmpdir(), 'hotel-management-uploads'),
    );
  });

  it('reads UPLOAD_DIR when called, not when the module was loaded (.env arrives later)', () => {
    delete process.env.UPLOAD_DIR;
    const before = resolveUploadRoot();
    process.env.UPLOAD_DIR = '/late/from-dotenv';
    expect(resolveUploadRoot()).not.toBe(before);
    expect(resolveUploadRoot()).toBe(path.resolve('/late/from-dotenv'));
  });
});
