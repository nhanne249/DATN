import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  Between,
  In,
  LessThanOrEqual,
  MoreThan,
  MoreThanOrEqual,
  Not,
} from 'typeorm';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import {
  Payment,
  PaymentMethod,
  PaymentStatus,
} from '../booking/entities/payment.entity';
import { Expense } from '../finance/entities/expense.entity';
import { ServiceUsage } from '../booking/entities/service-usage.entity';
import { Room } from '../room/entities/room.entity';
import { Task, TaskStatus, TaskType } from '../task/entities/task.entity';
import {
  endOfVnDay,
  startOfVnDay,
  toVnDateKey,
} from '../common/utils/date.util';
import {
  NON_OCCUPYING_STATUSES,
  buildStayStats,
  dayLabel,
  percent,
  roomlessRoomCharges,
  shiftDayKey,
  stayNightKeys,
  sumByVnDay,
  sumValues,
  toAmount,
  vnDayKeys,
} from './stay-stats.util';

export interface ReportExportRow {
  date: string;
  type: string;
  amount: number;
  detail: string;
}

const sumAmounts = <T>(rows: T[], amount: (row: T) => unknown) =>
  rows.reduce((sum, row) => sum + toAmount(amount(row)), 0);

/**
 * Collected revenue split. Payments are not itemised, so service charges of the period are
 * attributed first (never more than was collected) and the rest goes to rooms: the two parts
 * always add up to the total.
 */
export const splitCollectedRevenue = (
  total: number,
  serviceCharges: number,
) => {
  const serviceRevenue = Math.min(
    Math.max(0, serviceCharges),
    Math.max(0, total),
  );
  return { roomRevenue: Math.max(0, total - serviceRevenue), serviceRevenue };
};

/** Payment methods grouped as the payments report shows them. */
const PAYMENT_BUCKETS: Record<string, PaymentMethod[]> = {
  bank: [PaymentMethod.TRANSFER],
  cash: [PaymentMethod.CASH],
  card: [PaymentMethod.CREDIT_CARD],
  ewallet: [PaymentMethod.MOMO, PaymentMethod.VN_PAY],
  other: [PaymentMethod.OTHER],
};
type PaymentBucket = 'bank' | 'cash' | 'card' | 'ewallet' | 'other';
const PAYMENT_BUCKET_KEYS: PaymentBucket[] = [
  'bank',
  'cash',
  'card',
  'ewallet',
  'other',
];

/** Unknown / legacy methods count as "other". */
const bucketOf = (method: string): PaymentBucket =>
  PAYMENT_BUCKET_KEYS.find((bucket) =>
    PAYMENT_BUCKETS[bucket].includes(method as PaymentMethod),
  ) ?? 'other';

const perBucket = <T>(value: (bucket: PaymentBucket) => T) =>
  Object.fromEntries(
    PAYMENT_BUCKET_KEYS.map((bucket) => [bucket, value(bucket)]),
  ) as Record<PaymentBucket, T>;

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    @InjectRepository(Expense)
    private readonly expenseRepo: Repository<Expense>,
    @InjectRepository(ServiceUsage)
    private readonly serviceUsageRepo: Repository<ServiceUsage>,
    @InjectRepository(Room)
    private readonly roomRepo: Repository<Room>,
    @InjectRepository(Task)
    private readonly taskRepo: Repository<Task>,
  ) {}

  private countActiveRooms(propertyId: string) {
    return this.roomRepo.count({
      where: { roomType: { propertyId, isActive: true } },
    });
  }

  /** Bookings holding a room on at least one night of [start, end]. */
  private findStays(propertyId: string, start: Date, end: Date) {
    return this.bookingRepo.find({
      where: {
        propertyId,
        status: Not(In(NON_OCCUPYING_STATUSES)),
        checkIn: LessThanOrEqual(end),
        checkOut: MoreThan(start),
      },
      relations: ['rooms'],
    });
  }

  private findCompletedPayments(propertyId: string, start: Date, end: Date) {
    return this.paymentRepo.find({
      where: {
        propertyId,
        status: PaymentStatus.COMPLETED,
        createdAt: Between(start, end),
      },
    });
  }

  private findServiceUsages(
    propertyId: string,
    start: Date,
    end: Date,
    relations: string[] = ['booking'],
  ) {
    // Charges on CANCELLED / NO_SHOW bookings were never earned
    return this.serviceUsageRepo.find({
      where: {
        booking: { propertyId, status: Not(In(NON_OCCUPYING_STATUSES)) },
        createdAt: Between(start, end),
      },
      relations,
    });
  }

  /** Occupied room-nights and earned room revenue per Vietnam day of `days`. */
  private async stayStats(bookings: Booking[], days: string[]) {
    const roomless = await roomlessRoomCharges(
      this.bookingRepo.manager,
      bookings,
    );
    return buildStayStats(bookings, days, roomless);
  }

  private findExpenses(propertyId: string, start: Date, end: Date) {
    return this.expenseRepo.find({
      where: { propertyId, isActive: true, date: Between(start, end) },
    });
  }

  /**
   * One row per month: collected revenue split into rooms and services, expenses, gross
   * profit, room-nights, occupancy, ADR and RevPAR (earned room revenue).
   */
  async getMonthlyReport(propertyId: string, year: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('year must be a valid 4-digit year');
    }
    const startDate = startOfVnDay(`${year}-01-01`);
    const endDate = endOfVnDay(`${year}-12-31`);

    const [payments, expenses, stays, totalRooms, serviceUsages] =
      await Promise.all([
        this.findCompletedPayments(propertyId, startDate, endDate),
        this.findExpenses(propertyId, startDate, endDate),
        this.findStays(propertyId, startDate, endDate),
        this.countActiveRooms(propertyId),
        this.findServiceUsages(propertyId, startDate, endDate, []),
      ]);

    const days = vnDayKeys(startDate, endDate);
    const { roomNightsByDay, roomRevenueByDay } = await this.stayStats(
      stays,
      days,
    );
    const toMonth = (byDay: Map<string, number>) => {
      const byMonth = new Map<string, number>();
      byDay.forEach((value, day) => {
        const month = day.slice(0, 7);
        byMonth.set(month, (byMonth.get(month) ?? 0) + value);
      });
      return byMonth;
    };
    const revenueByMonth = toMonth(
      sumByVnDay(
        payments,
        (p) => p.createdAt,
        (p) => p.amount,
      ),
    );
    const servicesByMonth = toMonth(
      sumByVnDay(
        serviceUsages,
        (u) => u.createdAt,
        (u) => u.amount,
      ),
    );
    const expenseByMonth = toMonth(
      sumByVnDay(
        expenses,
        (e) => e.date,
        (e) => e.amount,
      ),
    );
    const roomNightsByMonth = toMonth(roomNightsByDay);
    const earnedByMonth = toMonth(roomRevenueByDay);

    return Array.from({ length: 12 }, (_, index) => {
      const mm = String(index + 1).padStart(2, '0');
      const month = `${year}-${mm}`;
      const daysInMonth = days.filter((day) => day.startsWith(month)).length;
      const revenue = revenueByMonth.get(month) ?? 0;
      const expense = expenseByMonth.get(month) ?? 0;
      const roomNights = roomNightsByMonth.get(month) ?? 0;
      const availableRoomNights = totalRooms * daysInMonth;
      const earnedRoomRevenue = earnedByMonth.get(month) ?? 0;
      return {
        month: `${mm}/${year}`,
        revenue,
        ...splitCollectedRevenue(revenue, servicesByMonth.get(month) ?? 0),
        expense,
        gross: revenue - expense,
        roomNights,
        availableRoomNights,
        occupancy: Math.round(percent(roomNights, availableRoomNights)),
        adr: Math.round(roomNights > 0 ? earnedRoomRevenue / roomNights : 0),
        revpar: Math.round(
          availableRoomNights > 0 ? earnedRoomRevenue / availableRoomNights : 0,
        ),
      };
    });
  }

  /**
   * Revenue = successful (COMPLETED) payments in the range, split into rooms and services by
   * splitCollectedRevenue — the KPI and the pie use the same split.
   */
  async getRevenueReport(propertyId: string, startDate: Date, endDate: Date) {
    const [payments, serviceUsages] = await Promise.all([
      this.findCompletedPayments(propertyId, startDate, endDate),
      this.findServiceUsages(propertyId, startDate, endDate),
    ]);

    const totalRevenue = sumAmounts(payments, (p) => p.amount);
    const serviceCharges = sumAmounts(serviceUsages, (u) => u.amount);
    const { roomRevenue, serviceRevenue } = splitCollectedRevenue(
      totalRevenue,
      serviceCharges,
    );

    const kpi = {
      totalRevenue,
      roomRevenue,
      serviceRevenue,
      totalCollected: totalRevenue,
    };

    const pieData = [
      { name: 'Tiền phòng', value: roomRevenue, color: '#3b82f6' },
      { name: 'Dịch vụ', value: serviceRevenue, color: '#10b981' },
    ];

    const paymentsByDay = sumByVnDay(
      payments,
      (p) => p.createdAt,
      (p) => p.amount,
    );
    const servicesByDay = sumByVnDay(
      serviceUsages,
      (u) => u.createdAt,
      (u) => u.amount,
    );
    const lineData = vnDayKeys(startDate, endDate).map((date) => ({
      date,
      total: paymentsByDay.get(date) ?? 0,
      services: servicesByDay.get(date) ?? 0,
    }));

    return { kpi, pieData, data: lineData };
  }

  async getServicesReport(propertyId: string, startDate: Date, endDate: Date) {
    const usages = await this.findServiceUsages(
      propertyId,
      startDate,
      endDate,
      ['service', 'booking'],
    );

    const stats: Record<
      string,
      { name: string; quantity: number; revenue: number }
    > = {};
    let totalRev = 0;
    let totalQty = 0;

    usages.forEach((u) => {
      const serviceId = u.serviceId || 'unknown';
      if (!stats[serviceId]) {
        stats[serviceId] = {
          name: u.service?.name || 'Unknown',
          quantity: 0,
          revenue: 0,
        };
      }
      const quantity = toAmount(u.quantity);
      const amount = toAmount(u.amount);
      stats[serviceId].quantity += quantity;
      stats[serviceId].revenue += amount;
      totalRev += amount;
      totalQty += quantity;
    });

    const sortedByRev = Object.values(stats).sort(
      (a, b) => b.revenue - a.revenue,
    );
    const sortedByQty = Object.values(stats).sort(
      (a, b) => b.quantity - a.quantity,
    );

    const kpi = {
      totalRev,
      totalQty,
      topRev: sortedByRev[0] || { name: 'N/A', revenue: 0 },
      topCnt: sortedByQty[0]
        ? { name: sortedByQty[0].name, count: sortedByQty[0].quantity }
        : { name: 'N/A', count: 0 },
    };

    // Trend data (last 7 days of the range)
    const usagesByDay = sumByVnDay(
      usages,
      (u) => u.createdAt,
      (u) => u.amount,
    );
    const endKey = toVnDateKey(endDate);
    const trendData = Array.from({ length: 7 }, (_, index) => {
      const day = shiftDayKey(endKey, index - 6);
      return { time: dayLabel(day), services: usagesByDay.get(day) ?? 0 };
    });

    return { kpi, data: sortedByRev, trendData };
  }

  async getOperationsReport(
    propertyId: string,
    startDate: Date,
    endDate: Date,
  ) {
    const [bookings, totalRooms, tasks] = await Promise.all([
      // Overlapping the range also covers every arrival and departure inside it
      this.bookingRepo.find({
        where: {
          propertyId,
          status: Not(In(NON_OCCUPYING_STATUSES)),
          checkIn: LessThanOrEqual(endDate),
          checkOut: MoreThanOrEqual(startDate),
        },
        relations: ['rooms'],
      }),
      this.countActiveRooms(propertyId),
      this.taskRepo.find({
        where: {
          propertyId,
          type: TaskType.HOUSEKEEPING,
          createdAt: Between(startDate, endDate),
        },
        select: { id: true, status: true },
      }),
    ]);

    const days = vnDayKeys(startDate, endDate);
    const { roomNightsByDay } = buildStayStats(bookings, days);
    const checkInsByDay = sumByVnDay(
      bookings.filter(
        (b) =>
          b.status === BookingStatus.CHECKED_IN ||
          b.status === BookingStatus.CHECKED_OUT,
      ),
      (b) => b.actualCheckIn ?? b.checkIn,
    );
    const checkOutsByDay = sumByVnDay(
      bookings.filter((b) => b.status === BookingStatus.CHECKED_OUT),
      (b) => b.actualCheckOut ?? b.checkOut,
    );

    let totalCheckIn = 0;
    let totalCheckOut = 0;
    const data = days.map((day) => {
      const checkIn = checkInsByDay.get(day) ?? 0;
      const checkOut = checkOutsByDay.get(day) ?? 0;
      totalCheckIn += checkIn;
      totalCheckOut += checkOut;
      return {
        date: dayLabel(day),
        checkIn,
        checkOut,
        occ: Math.round(percent(roomNightsByDay.get(day) ?? 0, totalRooms)),
      };
    });

    const completedTasks = tasks.filter(
      (task) => task.status === TaskStatus.COMPLETED,
    ).length;
    const totalTasks = tasks.length;

    const kpi = {
      avgOcc: Math.round(
        percent(sumValues(roomNightsByDay), totalRooms * days.length),
      ),
      totalCheckIn,
      totalCheckOut,
      cleanPercent:
        totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 100,
    };

    return { kpi, data };
  }

  async getReportSummary(propertyId: string, startDate: Date, endDate: Date) {
    const [
      revenueReport,
      paymentsReport,
      operationsReport,
      performance,
      expenses,
    ] = await Promise.all([
      this.getRevenueReport(propertyId, startDate, endDate),
      this.getPaymentsReport(propertyId, startDate, endDate),
      this.getOperationsReport(propertyId, startDate, endDate),
      this.getPerformanceReport(propertyId, startDate, endDate),
      this.findExpenses(propertyId, startDate, endDate),
    ]);
    const expense = sumAmounts(expenses, (e) => e.amount);

    return {
      revenue: revenueReport.kpi,
      payments: paymentsReport.kpi,
      operations: operationsReport.kpi,
      performance: performance.kpi,
      profit: {
        expense,
        gross: revenueReport.kpi.totalRevenue - expense,
      },
    };
  }

  async exportRevenueReport(
    propertyId: string,
    startDate: Date,
    endDate: Date,
  ) {
    const revenueReport = await this.getRevenueReport(
      propertyId,
      startDate,
      endDate,
    );
    const rows: ReportExportRow[] = (revenueReport.data || []).map(
      (item: any) => ({
        date: item.date,
        type: 'Revenue',
        amount: item.total || 0,
        detail: `Revenue ${item.total || 0}`,
      }),
    );
    const compact = (date: Date) => toVnDateKey(date).replace(/-/g, '');

    return {
      filename: `revenue-${propertyId}-${compact(startDate)}-${compact(endDate)}.csv`,
      rows,
    };
  }

  /**
   * Completed payments of the range per method group — bank (transfer), cash, card, e-wallet
   * (MoMo / VNPay) and other — so the groups add up to `total`. `debt` = balance still due on
   * the (not cancelled / no-show) stays overlapping the range.
   */
  async getPaymentsReport(propertyId: string, startDate: Date, endDate: Date) {
    const [payments, stays] = await Promise.all([
      this.findCompletedPayments(propertyId, startDate, endDate),
      this.bookingRepo.find({
        where: {
          propertyId,
          status: Not(In(NON_OCCUPYING_STATUSES)),
          checkIn: LessThanOrEqual(endDate),
          checkOut: MoreThan(startDate),
        },
        select: { id: true, remainingAmount: true },
      }),
    ]);

    const inBucket = perBucket((bucket) =>
      payments.filter((p) => bucketOf(p.method) === bucket),
    );
    const kpi = {
      ...perBucket((bucket) => sumAmounts(inBucket[bucket], (p) => p.amount)),
      total: sumAmounts(payments, (p) => p.amount),
      debt: sumAmounts(stays, (b) => b.remainingAmount),
    };

    const byDay = perBucket((bucket) =>
      sumByVnDay(
        inBucket[bucket],
        (p) => p.createdAt,
        (p) => p.amount,
      ),
    );
    const data = vnDayKeys(startDate, endDate).map((day) => ({
      date: dayLabel(day),
      ...perBucket((bucket) => byDay[bucket].get(day) ?? 0),
    }));

    return { kpi, data };
  }

  /**
   * ADR = earned room revenue / occupied room-nights, OCC = occupied room-nights /
   * (active rooms × nights in range), RevPAR = earned room revenue / available
   * room-nights. Room revenue is the room charge only (nightly room prices): services,
   * minibar, laundry and rentals are not part of ADR / RevPAR.
   */
  async getPerformanceReport(
    propertyId: string,
    startDate: Date,
    endDate: Date,
  ) {
    const [bookings, totalRooms] = await Promise.all([
      this.findStays(propertyId, startDate, endDate),
      this.countActiveRooms(propertyId),
    ]);

    const days = vnDayKeys(startDate, endDate);
    const { roomNightsByDay, roomRevenueByDay } = await this.stayStats(
      bookings,
      days,
    );
    const roomNights = sumValues(roomNightsByDay);
    const roomRevenue = sumValues(roomRevenueByDay);
    const availableRoomNights = totalRooms * days.length;

    const stays = bookings.filter(
      (b) => !NON_OCCUPYING_STATUSES.includes(b.status),
    );
    const totalNights = stays.reduce(
      (sum, b) => sum + stayNightKeys(b.checkIn, b.checkOut).length,
      0,
    );

    const adr = roomNights > 0 ? roomRevenue / roomNights : 0;
    const occ = percent(roomNights, availableRoomNights);
    const revpar =
      availableRoomNights > 0 ? roomRevenue / availableRoomNights : 0;
    const alos = stays.length > 0 ? totalNights / stays.length : 0;

    const kpi = {
      adr: Math.round(adr),
      revpar: Math.round(revpar),
      occ: Math.round(occ),
      alos: parseFloat(alos.toFixed(1)),
      roomNights,
      availableRoomNights,
      roomRevenue: Math.round(roomRevenue),
    };

    const data = days.map((day) => {
      const dayRoomNights = roomNightsByDay.get(day) ?? 0;
      const dayRevenue = roomRevenueByDay.get(day) ?? 0;
      return {
        date: dayLabel(day),
        adr: Math.round(dayRoomNights > 0 ? dayRevenue / dayRoomNights : 0),
        revpar: Math.round(totalRooms > 0 ? dayRevenue / totalRooms : 0),
      };
    });

    return { kpi, data };
  }
}
