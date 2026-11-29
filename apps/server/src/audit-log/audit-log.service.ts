import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { parseRangeEnd, parseRangeStart } from '../common/utils/date.util';

@Injectable()
export class AuditLogService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepo: Repository<AuditLog>,
  ) {}

  async logAction(
    userId: string | undefined,
    action: string,
    ipAddress?: string,
    details?: Record<string, unknown>,
    userName?: string,
  ) {
    const log = this.auditLogRepo.create({
      userId,
      userName,
      action,
      ipAddress,
      details,
    });
    await this.auditLogRepo.save(log);
  }

  async log(params: {
    userId: string | undefined;
    action: string;
    details?: Record<string, unknown>;
    ipAddress?: string;
    userName?: string;
    [key: string]: any;
  }) {
    const { userId, action, ipAddress, details, userName, ...rest } = params;
    return this.logAction(
      userId,
      action,
      ipAddress,
      {
        ...details,
        ...rest,
      },
      userName,
    );
  }

  /** The UPLOAD_FILE entry written when a media file was stored (used for delete ownership). */
  async findUploadRecord(fileName: string) {
    return this.auditLogRepo
      .createQueryBuilder('log')
      .where('log.action = :action', { action: 'UPLOAD_FILE' })
      .andWhere("log.details ->> 'fileName' = :fileName", { fileName })
      .orderBy('log.createdAt', 'DESC')
      .getOne();
  }

  async findAll(query: {
    limit?: number;
    offset?: number;
    userId?: string;
    action?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const {
      limit = 50,
      offset = 0,
      userId,
      action,
      startDate,
      endDate,
    } = query;
    const qb = this.auditLogRepo.createQueryBuilder('log');

    if (userId) {
      qb.andWhere('log.userId = :userId', { userId });
    }

    if (action) {
      qb.andWhere('log.action ILIKE :action', { action: `%${action}%` });
    }

    // 'yyyy-MM-dd' filters are whole Vietnam calendar days (the process runs in UTC);
    // unparsable values are ignored instead of failing the query.
    const from = parseRangeStart(startDate);
    if (from) qb.andWhere('log.createdAt >= :startDate', { startDate: from });

    const to = parseRangeEnd(endDate);
    if (to) qb.andWhere('log.createdAt <= :endDate', { endDate: to });

    qb.orderBy('log.createdAt', 'DESC');
    qb.take(limit);
    qb.skip(offset);

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }
}
