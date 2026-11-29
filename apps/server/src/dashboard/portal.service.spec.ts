import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ROLE } from '../user/enum/role';
import { PortalService } from './portal.service';

describe('PortalService OTA delegation', () => {
  const makeService = () => {
    const portalRecordRepo = {
      create: jest.fn((value: unknown) => value),
      save: jest.fn(async (value: unknown) => value),
    };
    const otaService = {
      createChannel: jest.fn(),
      findChannelById: jest.fn(),
      refreshChannel: jest.fn(),
    };

    const service = new PortalService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      portalRecordRepo as any,
      otaService as any,
      {} as any,
    );
    return { service, otaService, portalRecordRepo };
  };

  const actor = {
    id: 'user-1',
    role: ROLE.INTERNAL_USER,
    propertyId: 'property-1',
  };

  it('connectChannel uses OtaService.createChannel with actor ownership context', async () => {
    const { service, otaService } = makeService();
    otaService.createChannel.mockResolvedValue({
      id: 'channel-1',
      name: 'Channex',
      propertyId: 'property-1',
    });

    await service.connectChannel('property-1', actor, {
      name: 'Channex',
      type: 'channex',
    });

    expect(otaService.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 'property-1',
        isActive: true,
      }),
      actor,
    );
  });

  it('refreshChannel rejects when route propertyId does not match channel property', async () => {
    const { service, otaService } = makeService();
    otaService.findChannelById.mockResolvedValue({
      id: 'channel-1',
      propertyId: 'property-2',
    });

    await expect(
      service.refreshChannel('property-1', 'channel-1', actor),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(otaService.refreshChannel).not.toHaveBeenCalled();
  });
});

describe('PortalService business rules', () => {
  const actor = {
    id: 'user-1',
    role: ROLE.INTERNAL_USER,
    propertyId: 'property-1',
  };

  const build = (overrides: Record<string, any> = {}) => {
    const repos = {
      bookingRepo: {},
      roomRepo: {},
      roomTypeRepo: {},
      otaChannelRepo: {},
      otaMappingRepo: {},
      syncLogRepo: {},
      expenseRepo: {},
      paymentRepo: {},
      userRepo: {},
      auditLogRepo: {},
      websiteConfigRepo: {},
      portalRecordRepo: {
        create: jest.fn((value: unknown) => value),
        save: jest.fn(async (value: unknown) => value),
        find: jest.fn().mockResolvedValue([]),
      },
      otaService: { pullAndSyncReservations: jest.fn() },
      userService: {},
      ...overrides,
    };
    const service = new PortalService(
      repos.bookingRepo as any,
      repos.roomRepo as any,
      repos.roomTypeRepo as any,
      repos.otaChannelRepo as any,
      repos.otaMappingRepo as any,
      repos.syncLogRepo as any,
      repos.expenseRepo as any,
      repos.paymentRepo as any,
      repos.userRepo as any,
      repos.auditLogRepo as any,
      repos.websiteConfigRepo as any,
      repos.portalRecordRepo as any,
      repos.otaService as any,
      repos.userService as any,
    );
    return { service, repos };
  };

  it('monthly calendar counts booked rooms per night and frees the room on the check-out day', async () => {
    const roomQb = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(4),
    };
    const { service } = build({
      roomRepo: { createQueryBuilder: jest.fn(() => roomQb) },
      bookingRepo: {
        find: jest.fn().mockResolvedValue([
          {
            id: 'b1',
            status: 'CONFIRMED',
            // 14:00 on 10 Oct → 12:00 on 12 Oct (Vietnam time), two rooms
            checkIn: new Date('2026-10-10T07:00:00.000Z'),
            checkOut: new Date('2026-10-12T05:00:00.000Z'),
            rooms: [{ id: 'br1' }, { id: 'br2' }],
          },
        ]),
      },
    });

    const result = await service.getMonthlyCalendar('property-1', 2026, 10);
    const day = (n: number) => result.days[n - 1];

    expect(result.days).toHaveLength(31);
    expect(day(10)).toMatchObject({ occupied: 2, checkIn: 1, checkOut: 0, occupancyRate: 50 });
    expect(day(11)).toMatchObject({ occupied: 2, occupancyRate: 50 });
    expect(day(12)).toMatchObject({ occupied: 0, checkOut: 1, occupancyRate: 0 });
  });

  it('applyDynamicPricing rejects a missing or out-of-range adjustment instead of saving NaN', async () => {
    const roomTypeRepo = { findOne: jest.fn(), save: jest.fn() };
    const { service } = build({ roomTypeRepo });

    for (const adjustmentPercent of [undefined, Number.NaN, -95, 600]) {
      await expect(
        service.applyDynamicPricing('property-1', 'user-1', {
          roomTypeId: 'rt-1',
          adjustmentPercent: adjustmentPercent as unknown as number,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(roomTypeRepo.save).not.toHaveBeenCalled();
  });

  it('resyncChannels uses the real Channex pull and never logs a fake success', async () => {
    const otaService = {
      pullAndSyncReservations: jest
        .fn()
        .mockResolvedValue({ success: true, total: 3, created: 1, updated: 2, ignored: 0 }),
    };
    const syncLogRepo = { create: jest.fn(), save: jest.fn() };
    const { service, repos } = build({
      otaService,
      syncLogRepo,
      otaChannelRepo: {
        find: jest.fn().mockResolvedValue([
          { id: 'c1', name: 'Channex', type: 'channex', propertyId: 'property-1' },
          { id: 'c2', name: 'Agoda', type: 'agoda', propertyId: 'property-1' },
        ]),
      },
    });

    const result = await service.resyncChannels('property-1', actor);

    expect(otaService.pullAndSyncReservations).toHaveBeenCalledTimes(1);
    expect(otaService.pullAndSyncReservations).toHaveBeenCalledWith('c1', actor);
    expect(syncLogRepo.save).not.toHaveBeenCalled();
    expect(result).toMatchObject({ synced: 1, failed: 0, notSupported: 1 });
    expect(repos.portalRecordRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'Not synced' }),
    );
  });

  it('does not invent reviews or restrictions', async () => {
    const { service } = build();
    await expect(service.getChannelReviews('property-1')).resolves.toEqual([]);
    await expect(service.getChannelRestrictions('property-1')).resolves.toEqual([]);
  });

  it('deletes channel restriction and message/review templates scoped by propertyId', async () => {
    const record = {
      id: 'rec-1',
      propertyId: 'property-1',
      module: 'channel-restriction',
      isActive: true,
      status: 'Draft',
      payload: {},
    };
    const portalRecordRepo = {
      findOne: jest.fn().mockResolvedValue(record),
      find: jest.fn().mockResolvedValue([
        {
          id: 'tpl-1',
          title: 'Early check-in',
          status: 'Active',
          payload: { content: 'Welcome!' },
          updatedAt: new Date(),
        },
      ]),
      save: jest.fn(async (val: any) => val),
    };
    const { service } = build({ portalRecordRepo });

    await expect(
      service.deleteChannelRestriction('property-1', 'rec-1', 'user-1'),
    ).resolves.toEqual({ success: true });
    expect(record.isActive).toBe(false);
    expect(record.status).toBe('Deleted');

    const templates = await service.getMessageTemplates('property-1');
    expect(templates).toHaveLength(1);
    expect(templates[0]).toMatchObject({
      id: 'tpl-1',
      title: 'Early check-in',
      content: 'Welcome!',
    });

    portalRecordRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.deleteReviewTemplate('property-1', 'missing', 'user-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates and deletes recurring expenses scoped by propertyId', async () => {
    const expense = {
      id: 'exp-1',
      propertyId: 'property-1',
      title: 'Internet',
      category: 'Recurring',
      amount: 500000,
      recurringInterval: 'monthly',
      date: new Date('2026-11-01'),
      isRecurring: true,
      isActive: true,
    };
    const expenseRepo = {
      findOne: jest.fn().mockResolvedValue(expense),
      save: jest.fn(async (val: any) => val),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const { service } = build({ expenseRepo });

    const updated = await service.updateRecurringExpense(
      'property-1',
      'exp-1',
      'user-1',
      { isActive: false, amount: 650000 },
    );
    expect(updated).toMatchObject({
      id: 'exp-1',
      amount: 650000,
      isActive: false,
      status: 'Paused',
    });

    await expect(
      service.deleteRecurringExpense('property-1', 'exp-1', 'user-1'),
    ).resolves.toEqual({ success: true });

    expenseRepo.delete.mockResolvedValueOnce({ affected: 0 });
    await expect(
      service.deleteRecurringExpense('property-1', 'missing', 'user-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('issues and deletes manual e-invoice drafts', async () => {
    const invoiceRecord = {
      id: 'inv-1',
      propertyId: 'property-1',
      module: 'e-invoice',
      isActive: true,
      status: 'Pending sign',
      payload: {
        invoiceNo: 'INV-2026-001',
        customerName: 'Cong ty ABC',
        total: 1200000,
      },
      createdAt: new Date(),
    };
    const portalRecordRepo = {
      findOne: jest.fn().mockResolvedValue(invoiceRecord),
      save: jest.fn(async (val: any) => val),
    };
    const { service } = build({ portalRecordRepo });

    const issued = await service.updateEInvoice(
      'property-1',
      'inv-1',
      'user-1',
      { status: 'Issued' },
    );
    expect(issued).toMatchObject({
      id: 'inv-1',
      status: 'Issued',
      source: 'manual',
    });

    await expect(
      service.deleteEInvoice('property-1', 'inv-1', 'user-1'),
    ).resolves.toEqual({ success: true });
    expect(invoiceRecord.isActive).toBe(false);
  });
});
