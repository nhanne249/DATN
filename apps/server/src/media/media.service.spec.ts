import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MediaService, detectImageType } from './media.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { ROLE } from '../user/enum/role';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(16),
]);

describe('MediaService', () => {
  let uploadDir: string;
  let service: MediaService;
  const auditLog = { log: jest.fn(), findUploadRecord: jest.fn() };
  const userRepo = { findOne: jest.fn() };
  const staff = { id: 'user-1', role: ROLE.INTERNAL_USER, propertyId: 'prop-1' };

  beforeEach(() => {
    jest.resetAllMocks();
    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-spec-'));
    process.env.UPLOAD_DIR = uploadDir;
    service = new MediaService(
      auditLog as unknown as AuditLogService,
      userRepo as unknown as Repository<any>,
    );
  });

  afterEach(() => {
    delete process.env.UPLOAD_DIR;
    fs.rmSync(uploadDir, { recursive: true, force: true });
  });

  it('detects images by magic bytes', () => {
    expect(detectImageType(PNG)).toBe('png');
    expect(detectImageType(Buffer.from('GIF89a......', 'latin1'))).toBe('gif');
    expect(detectImageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'))).toBe('webp');
    expect(detectImageType(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
  });

  it('stores a valid image under a random name with the detected extension', async () => {
    const result = await service.uploadFile({ originalname: 'photo.JPG', buffer: PNG, size: PNG.length }, staff);

    expect(result.filename).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(fs.existsSync(path.join(uploadDir, result.filename))).toBe(true);
  });

  it('rejects HTML/SVG uploads even when renamed to an image extension', async () => {
    const html = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');

    await expect(
      service.uploadFile({ originalname: 'x.svg', buffer: html, size: html.length }, staff),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.uploadFile({ originalname: 'x.png', buffer: html, size: html.length }, staff),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fs.readdirSync(uploadDir)).toHaveLength(0);
  });

  it('rejects traversal and non-generated file names on delete', async () => {
    await expect(service.deleteFile('../secret.txt', staff)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.deleteFile('index.html', staff)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to delete an upload of another property', async () => {
    const name = '0b7e1c9a-1111-4222-8333-444455556666.png';
    fs.writeFileSync(path.join(uploadDir, name), PNG);
    auditLog.findUploadRecord.mockResolvedValue({ userId: 'user-9', details: { propertyId: 'prop-2' } });

    await expect(service.deleteFile(name, staff)).rejects.toBeInstanceOf(ForbiddenException);
    expect(fs.existsSync(path.join(uploadDir, name))).toBe(true);
  });
});
