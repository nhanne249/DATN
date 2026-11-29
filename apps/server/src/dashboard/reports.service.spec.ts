import { ReportsService } from './reports.service';
import { BookingStatus } from '../booking/entities/booking.entity';
import {
  PaymentMethod,
  PaymentStatus,
} from '../booking/entities/payment.entity';
import { FindOperator } from 'typeorm';
import { TaskStatus } from '../task/entities/task.entity';
import { endOfVnDay, startOfVnDay } from '../common/utils/date.util';

describe('ReportsService', () => {
  let service: ReportsService;
  let bookingRepo: any;
  let paymentRepo: any;
  let expenseRepo: any;
  let serviceUsageRepo: any;
  let roomRepo: any;
  let taskRepo: any;

  beforeEach(() => {
    bookingRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    paymentRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    expenseRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    serviceUsageRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    roomRepo = {
      count: jest.fn().mockResolvedValue(0),
    };
    taskRepo = {
      find: jest.fn().mockResolvedValue([]),
    };

    service = new ReportsService(
      bookingRepo,
      paymentRepo,
      expenseRepo,
      serviceUsageRepo,
      roomRepo,
      taskRepo,
    );
  });

  it('computes ADR / occupancy / RevPAR from occupied room-nights in the range', async () => {
    bookingRepo.find.mockResolvedValue([
      {
        id: 'b1',
        // 2 nights × 200 room + 300 of services / minibar: only the room part counts
        totalAmount: 700,
        // 14:00 Jan 10 → 12:00 Jan 12 (Vietnam time): nights of Jan 10 and Jan 11
        checkIn: new Date('2026-01-10T07:00:00.000Z'),
        checkOut: new Date('2026-01-12T05:00:00.000Z'),
        status: BookingStatus.CONFIRMED,
        rooms: [{ id: 'br1', priceAtBooking: '200.00' }],
      },
      {
        id: 'b2',
        totalAmount: 900,
        checkIn: new Date('2026-01-10T07:00:00.000Z'),
        checkOut: new Date('2026-01-11T05:00:00.000Z'),
        status: BookingStatus.CANCELLED,
        rooms: [{ id: 'br2', priceAtBooking: 900 }],
      },
    ]);
    roomRepo.count.mockResolvedValue(2);

    const result = await service.getPerformanceReport(
      'prop-1',
      startOfVnDay('2026-01-10'),
      endOfVnDay('2026-01-11'),
    );

    // 2 occupied room-nights out of 2 rooms × 2 nights
    expect(result.kpi.occ).toBe(50);
    expect(result.kpi.adr).toBe(200);
    expect(result.kpi.revpar).toBe(100);
    expect(result.kpi.alos).toBe(2);
    expect(result.kpi).toMatchObject({
      roomNights: 2,
      availableRoomNights: 4,
      roomRevenue: 400,
    });
    expect(result.data).toEqual([
      { date: '10/01', adr: 200, revpar: 100 },
      { date: '11/01', adr: 200, revpar: 100 },
    ]);
  });

  it('revenue is the sum of successful payments, without adding service usages on top', async () => {
    paymentRepo.find.mockResolvedValue([
      { amount: 300, createdAt: new Date('2026-01-10T03:00:00.000Z') },
      // 23:30 on Jan 10 in Vietnam, already Jan 10 16:30 UTC
      { amount: 200, createdAt: new Date('2026-01-10T16:30:00.000Z') },
    ]);
    serviceUsageRepo.find.mockResolvedValue([
      { amount: 100, createdAt: new Date('2026-01-10T05:00:00.000Z') },
    ]);

    const result = await service.getRevenueReport(
      'prop-1',
      startOfVnDay('2026-01-10'),
      endOfVnDay('2026-01-11'),
    );

    expect(paymentRepo.find).toHaveBeenCalledWith({
      where: expect.objectContaining({ status: PaymentStatus.COMPLETED }),
    });
    expect(result.kpi).toEqual({
      totalRevenue: 500,
      roomRevenue: 400,
      serviceRevenue: 100,
      totalCollected: 500,
    });
    expect(result.data).toEqual([
      { date: '2026-01-10', total: 500, services: 100 },
      { date: '2026-01-11', total: 0, services: 0 },
    ]);
  });

  it('never attributes more to services than was collected (KPI and pie agree)', async () => {
    paymentRepo.find.mockResolvedValue([
      { amount: 1000, createdAt: new Date('2026-01-10T03:00:00.000Z') },
    ]);
    serviceUsageRepo.find.mockResolvedValue([
      { amount: 2000, createdAt: new Date('2026-01-10T05:00:00.000Z') },
    ]);

    const result = await service.getRevenueReport(
      'prop-1',
      startOfVnDay('2026-01-10'),
      endOfVnDay('2026-01-10'),
    );

    expect(result.kpi).toMatchObject({
      totalRevenue: 1000,
      roomRevenue: 0,
      serviceRevenue: 1000,
    });
    expect(result.pieData.map((slice) => slice.value)).toEqual([0, 1000]);
  });

  it('leaves services of cancelled / no-show bookings out of the reports', async () => {
    await service.getServicesReport(
      'prop-1',
      startOfVnDay('2026-01-10'),
      endOfVnDay('2026-01-10'),
    );

    const where = serviceUsageRepo.find.mock.calls[0][0].where;
    expect(where.booking.propertyId).toBe('prop-1');
    expect(where.booking.status).toBeInstanceOf(FindOperator);
    expect(JSON.stringify(where.booking.status)).toContain(
      BookingStatus.CANCELLED,
    );
    expect(JSON.stringify(where.booking.status)).toContain(
      BookingStatus.NO_SHOW,
    );
  });

  it('reports every payment method and the balance still due', async () => {
    paymentRepo.find.mockResolvedValue([
      {
        amount: 100,
        method: PaymentMethod.TRANSFER,
        createdAt: new Date('2026-01-10T03:00:00.000Z'),
      },
      {
        amount: 200,
        method: PaymentMethod.CASH,
        createdAt: new Date('2026-01-10T03:00:00.000Z'),
      },
      {
        amount: 300,
        method: PaymentMethod.CREDIT_CARD,
        createdAt: new Date('2026-01-10T03:00:00.000Z'),
      },
      {
        amount: 400,
        method: PaymentMethod.MOMO,
        createdAt: new Date('2026-01-10T03:00:00.000Z'),
      },
      {
        amount: 500,
        method: PaymentMethod.VN_PAY,
        createdAt: new Date('2026-01-11T03:00:00.000Z'),
      },
      {
        amount: 600,
        method: PaymentMethod.OTHER,
        createdAt: new Date('2026-01-11T03:00:00.000Z'),
      },
    ]);
    bookingRepo.find.mockResolvedValue([
      { id: 'b1', remainingAmount: '150.00' },
      { id: 'b2', remainingAmount: 0 },
    ]);

    const result = await service.getPaymentsReport(
      'prop-1',
      startOfVnDay('2026-01-10'),
      endOfVnDay('2026-01-11'),
    );

    expect(result.kpi).toEqual({
      bank: 100,
      cash: 200,
      card: 300,
      ewallet: 900,
      other: 600,
      total: 2100,
      debt: 150,
    });
    expect(result.data).toEqual([
      {
        date: '10/01',
        bank: 100,
        cash: 200,
        card: 300,
        ewallet: 400,
        other: 0,
      },
      { date: '11/01', bank: 0, cash: 0, card: 0, ewallet: 500, other: 600 },
    ]);
  });

  it('buckets check-ins by arrival day and check-outs by departure day', async () => {
    bookingRepo.find.mockResolvedValue([
      {
        id: 'b1',
        checkIn: new Date('2026-01-10T07:00:00.000Z'),
        checkOut: new Date('2026-01-12T05:00:00.000Z'),
        status: BookingStatus.CHECKED_OUT,
        rooms: [{ id: 'br1' }],
      },
    ]);
    roomRepo.count.mockResolvedValue(1);
    taskRepo.find.mockResolvedValue([
      { id: 't1', status: TaskStatus.COMPLETED },
      { id: 't2', status: TaskStatus.PENDING },
    ]);

    const result = await service.getOperationsReport(
      'prop-1',
      startOfVnDay('2026-01-10'),
      endOfVnDay('2026-01-12'),
    );

    expect(result.data).toEqual([
      { date: '10/01', checkIn: 1, checkOut: 0, occ: 100 },
      { date: '11/01', checkIn: 0, checkOut: 0, occ: 100 },
      { date: '12/01', checkIn: 0, checkOut: 1, occ: 0 },
    ]);
    expect(result.kpi).toEqual({
      avgOcc: 67,
      totalCheckIn: 1,
      totalCheckOut: 1,
      cleanPercent: 50,
    });
  });

  it('builds the monthly report from one bookings query and counts 31 Dec', async () => {
    paymentRepo.find.mockResolvedValue([
      // 23:30 on 31 Dec in Vietnam
      { amount: 250, createdAt: new Date('2026-12-31T16:30:00.000Z') },
    ]);
    expenseRepo.find.mockResolvedValue([
      { amount: 80, date: new Date('2026-01-15T02:00:00.000Z') },
    ]);
    serviceUsageRepo.find.mockResolvedValue([
      { amount: 50, createdAt: new Date('2026-12-20T05:00:00.000Z') },
    ]);
    bookingRepo.find.mockResolvedValue([
      {
        id: 'b1',
        totalAmount: 1000,
        checkIn: new Date('2026-02-01T07:00:00.000Z'),
        checkOut: new Date('2026-02-08T05:00:00.000Z'),
        status: BookingStatus.CHECKED_OUT,
        rooms: [{ id: 'br1', priceAtBooking: 140 }],
      },
    ]);
    roomRepo.count.mockResolvedValue(1);

    const result = await service.getMonthlyReport('prop-1', 2026);

    expect(bookingRepo.find).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(12);
    expect(result[0]).toMatchObject({
      month: '01/2026',
      revenue: 0,
      expense: 80,
      gross: -80,
      occupancy: 0,
      roomNights: 0,
    });
    // 7 of 28 nights in February at 140 a night
    expect(result[1]).toMatchObject({
      occupancy: 25,
      roomNights: 7,
      availableRoomNights: 28,
      adr: 140,
      revpar: 35,
    });
    expect(result[11]).toMatchObject({
      month: '12/2026',
      revenue: 250,
      roomRevenue: 200,
      serviceRevenue: 50,
      expense: 0,
      gross: 250,
      occupancy: 0,
    });
  });

  it('builds a report summary and export rows for revenue', async () => {
    jest.spyOn(service, 'getRevenueReport').mockResolvedValue({
      kpi: { totalRevenue: 100 },
      data: [{ date: '01/01', total: 100 }],
    } as any);
    jest.spyOn(service, 'getPaymentsReport').mockResolvedValue({
      kpi: { cash: 40, card: 60, bank: 0, debt: 0 },
    } as any);
    jest.spyOn(service, 'getOperationsReport').mockResolvedValue({
      kpi: { avgOcc: 70, totalCheckIn: 2, totalCheckOut: 1, cleanPercent: 90 },
    } as any);

    const summary = await service.getReportSummary(
      'prop-1',
      new Date('2026-01-01'),
      new Date('2026-01-31'),
    );
    const exportData = await service.exportRevenueReport(
      'prop-1',
      new Date('2026-01-01'),
      new Date('2026-01-31'),
    );

    expect(summary.revenue.totalRevenue).toBe(100);
    expect(summary.payments.cash).toBe(40);
    expect(summary.operations.avgOcc).toBe(70);
    expect(summary.performance).toMatchObject({
      adr: 0,
      occ: 0,
      roomNights: 0,
    });
    expect(summary.profit).toEqual({ expense: 0, gross: 100 });
    expect(exportData.rows[0].amount).toBe(100);
    expect(exportData.filename).toBe('revenue-prop-1-20260101-20260131.csv');
  });
});
