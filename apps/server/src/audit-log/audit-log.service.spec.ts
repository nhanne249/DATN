import { AuditLogService } from './audit-log.service';

describe('AuditLogService.findAll', () => {
  const qb = {
    andWhere: jest.fn(() => qb),
    orderBy: jest.fn(() => qb),
    take: jest.fn(() => qb),
    skip: jest.fn(() => qb),
    getManyAndCount: jest.fn(() => Promise.resolve([[], 0])),
  };
  const repo = { createQueryBuilder: jest.fn(() => qb) };
  const service = new AuditLogService(repo as any);

  beforeEach(() => jest.clearAllMocks());

  it('filters date-only bounds as whole Vietnam calendar days', async () => {
    await service.findAll({ startDate: '2026-11-07', endDate: '2026-11-07' });

    expect(qb.andWhere).toHaveBeenCalledWith('log.createdAt >= :startDate', {
      startDate: new Date('2026-11-06T17:00:00.000Z'),
    });
    expect(qb.andWhere).toHaveBeenCalledWith('log.createdAt <= :endDate', {
      endDate: new Date('2026-11-07T16:59:59.999Z'),
    });
  });

  it('ignores unparsable dates instead of failing the query', async () => {
    await service.findAll({ startDate: 'not-a-date', endDate: '' });
    expect(qb.andWhere).not.toHaveBeenCalled();
  });
});
