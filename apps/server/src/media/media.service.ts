import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { User } from '../user/entities/user.entity';
import { ROLE } from '../user/enum/role';
import { UserPayload } from '../common/interfaces/request-with-user.interface';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { resolveUploadRoot } from './upload-root';

export interface MediaUploadFile {
  originalname: string;
  buffer: Buffer;
  size: number;
  mimetype?: string;
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 10;

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
// Stored names are always <uuid>.<ext>; legacy uploads may carry any short extension
const STORED_FILENAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,10})?$/i;

type ImageType = 'jpg' | 'png' | 'gif' | 'webp';

/** Identifies the image format from its magic bytes; the client-supplied name/MIME is not trusted. */
export function detectImageType(buffer: Buffer): ImageType | null {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return 'jpg';
  if (
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'png';
  }
  const head6 = buffer.toString('latin1', 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'gif';
  if (
    buffer.toString('latin1', 0, 4) === 'RIFF' &&
    buffer.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly uploadPath = resolveUploadRoot();

  constructor(
    private readonly auditLogService: AuditLogService,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
  ) {
    if (!fs.existsSync(this.uploadPath)) {
      fs.mkdirSync(this.uploadPath, { recursive: true });
    }
  }

  async uploadFile(
    file: MediaUploadFile,
    actor: UserPayload,
  ): Promise<{ url: string; filename: string }> {
    const type = this.validateImage(file);
    return this.store(file, type, actor);
  }

  async uploadFiles(
    files: MediaUploadFile[],
    actor: UserPayload,
  ): Promise<{ url: string; filename: string }[]> {
    if (!Array.isArray(files) || files.length === 0) {
      throw new BadRequestException('Không có tệp nào được tải lên');
    }
    if (files.length > MAX_UPLOAD_FILES) {
      throw new BadRequestException(
        `Tối đa ${MAX_UPLOAD_FILES} tệp mỗi lần tải lên`,
      );
    }
    // Validate everything before writing anything
    const types = files.map((file) => this.validateImage(file));
    const results: { url: string; filename: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      results.push(await this.store(files[i], types[i], actor));
    }
    return results;
  }

  async deleteFile(fileName: string, actor: UserPayload): Promise<void> {
    if (
      typeof fileName !== 'string' ||
      path.basename(fileName) !== fileName ||
      !STORED_FILENAME.test(fileName)
    ) {
      throw new BadRequestException('Tên tệp không hợp lệ');
    }
    const resolved = path.resolve(this.uploadPath, fileName);
    // Prevent path traversal: the file must sit directly inside the upload directory
    if (!resolved.startsWith(this.uploadPath + path.sep)) {
      throw new BadRequestException('Tên tệp không hợp lệ');
    }

    await this.assertCanDelete(fileName, actor);

    if (!fs.existsSync(resolved)) {
      throw new NotFoundException('Không tìm thấy tệp');
    }
    await fs.promises.unlink(resolved);

    await this.auditLogService.log({
      userId: actor.id,
      action: 'DELETE_FILE',
      module: 'MEDIA',
      details: { fileName, propertyId: actor.propertyId ?? null },
    });
  }

  private validateImage(file: MediaUploadFile | undefined): ImageType {
    if (!file || !Buffer.isBuffer(file.buffer)) {
      throw new BadRequestException('Không có tệp nào được tải lên');
    }
    if (file.size > MAX_UPLOAD_BYTES || file.buffer.length > MAX_UPLOAD_BYTES) {
      throw new BadRequestException('Tệp vượt quá dung lượng cho phép (5 MB)');
    }
    const extension = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      throw new BadRequestException(
        'Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc GIF',
      );
    }
    const type = detectImageType(file.buffer);
    if (!type) {
      throw new BadRequestException('Nội dung tệp không phải là ảnh hợp lệ');
    }
    return type;
  }

  private async store(
    file: MediaUploadFile,
    type: ImageType,
    actor: UserPayload,
  ): Promise<{ url: string; filename: string }> {
    // Random name + extension derived from the detected content, never from the client
    const fileName = `${randomUUID()}.${type}`;
    await fs.promises.writeFile(
      path.join(this.uploadPath, fileName),
      file.buffer,
    );

    const apiBase = (
      process.env.PUBLIC_API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      '/api'
    ).replace(/\/+$/, '');
    const normalizedApiBase = apiBase.endsWith('/api')
      ? apiBase
      : `${apiBase}/api`;
    const fileUrl = `${normalizedApiBase}/uploads/${fileName}`;

    await this.auditLogService.log({
      userId: actor.id,
      action: 'UPLOAD_FILE',
      module: 'MEDIA',
      details: {
        originalName: file.originalname,
        fileName,
        size: file.size,
        propertyId: actor.propertyId ?? null,
      },
    });

    return {
      url: fileUrl,
      filename: fileName,
    };
  }

  /**
   * Uploads have no table of their own; ownership comes from the UPLOAD_FILE audit record
   * (its propertyId, or the uploader's current property for records written before that field).
   */
  private async assertCanDelete(fileName: string, actor: UserPayload) {
    if (actor.role === ROLE.ADMIN) return;

    const record = await this.auditLogService.findUploadRecord(fileName);
    let ownerPropertyId = record?.details?.propertyId as
      | string
      | null
      | undefined;
    if (record && ownerPropertyId === undefined && record.userId) {
      const uploader = await this.userRepo.findOne({
        where: { id: record.userId },
        select: ['id', 'propertyId'],
      });
      ownerPropertyId = uploader?.propertyId ?? null;
    }

    const sameProperty =
      !!actor.propertyId && ownerPropertyId === actor.propertyId;
    const ownUpload = !!record && record.userId === actor.id;
    if (!sameProperty && !ownUpload) {
      throw new ForbiddenException('Bạn không có quyền xóa tệp này');
    }
  }
}
