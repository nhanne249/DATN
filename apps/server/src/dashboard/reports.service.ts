import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import { Payment, PaymentMethod, PaymentStatus } from '../booking/entities/payment.entity';
import { Expense } from '../finance/entities/expense.entity';
import { ServiceUsage } from '../booking/entities/service-usage.entity';
import { Room } from '../room/entities/room.entity';
import { format, eachMonthOfInterval, subDays } from 'date-fns';

export interface ReportExportRow {
  date: string;
  type: string;
  amount: number;
  detail: string;
}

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
  ) { }

  async getMonthlyReport(propertyId: string, year: number) {
    const startDate = new Date(year, 0, 1);
    const endDate = new Date(year, 11, 31);

    const [payments, expenses, totalRooms] = await Promise.all([
      this.paymentRepo.find({
        where: {
          propertyId,
          status: PaymentStatus.COMPLETED,
          createdAt: Between(startDate, endDate),
        },
      }),
      this.expenseRepo.find({
        where: {
          propertyId,
          isActive: true,
          date: Between(startDate, endDate),
        },
      }),
      this.roomRepo.count({
        where: { roomType: { propertyId } },
      }),
    ]);

    const months = eachMonthOfInterval({ start: startDate, end: endDate });

    return Promise.all(
      months.map(async (month) => {
        const monthStr = format(month, 'MM/yyyy');
        const monthPayments = payments.filter(
          (p) => format(p.createdAt, 'MM/yyyy') === monthStr,
        );
        const monthExpenses = expenses.filter(
          (e) => format(e.date, 'MM/yyyy') === monthStr,
        );

        const bookings = await this.getBookingsForMonth(propertyId, month);

        return {
          month: monthStr,
          revenue: monthPayments.reduce((sum, p) => sum + p.amount, 0),
          expense: monthExpenses.reduce((sum, e) => sum + e.amount, 0),
          occupancy: totalRooms > 0 ? Math.round((bookings.length / Math.max(1, totalRooms * 30)) * 100) : 0,
        };
      }),
    );
  }

  async getRevenueReport(propertyId: string, startDate: Date, endDate: Date) {
    const [payments, serviceUsages] = await Promise.all([
      this.paymentRepo.find({
        where: {
          propertyId,
          status: PaymentStatus.COMPLETED,
          createdAt: Between(startDate, endDate),
        },
      }),
      this.serviceUsageRepo.find({
        where: {
          booking: { propertyId },
          createdAt: Between(startDate, endDate),
        },
        relations: ['booking'],
      }),
    ]);

    const roomRev = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const servRev = serviceUsages.reduce((sum, u) => sum + (u.amount || 0), 0);
    const totalRevenue = roomRev + servRev;

    const kpi = {
      totalRevenue,
      roomRevenue: roomRev,
      serviceRevenue: servRev,
      totalCollected: totalRevenue,
    };

    const pieData = [
      { name: 'Tiền phòng', value: roomRev, color: '#3b82f6' },
      { name: 'Dịch vụ', value: servRev, color: '#10b981' },
    ];

    const lineData: any[] = [];
    const curr = new Date(startDate);
    while (curr <= endDate) {
      const dateStr = format(curr, 'yyyy-MM-dd');
      const dayPayments = payments.filter(
        (p) => format(p.createdAt, 'yyyy-MM-dd') === dateStr,
      );
      const dayServices = serviceUsages.filter(
        (u) => format(u.createdAt, 'yyyy-MM-dd') === dateStr,
      );
      lineData.push({
        date: dateStr,
        total: dayPayments.reduce((sum, p) => sum + p.amount, 0),
        services: dayServices.reduce((sum, u) => sum + u.amount, 0),
      });
      curr.setDate(curr.getDate() + 1);
    }

    return { kpi, pieData, data: lineData };
  }

  async getServicesReport(propertyId: string, startDate: Date, endDate: Date) {
    const usages = await this.serviceUsageRepo.find({
      where: {
        booking: { propertyId },
        createdAt: Between(startDate, endDate),
      },
      relations: ['service', 'booking'],
    });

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
      stats[serviceId].quantity += u.quantity;
      stats[serviceId].revenue += u.amount;
      totalRev += u.amount;
      totalQty += u.quantity;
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
    const trendData: any[] = [];
    const trendEnd = new Date(endDate);
    const trendStart = subDays(trendEnd, 6);
    const curr = new Date(trendStart);
    while (curr <= trendEnd) {
      const dateStr = format(curr, 'yyyy-MM-dd');
      const dayUsages = usages.filter(
        (u) => format(u.createdAt, 'yyyy-MM-dd') === dateStr,
      );
      trendData.push({
        time: format(curr, 'dd/MM'),
        services: dayUsages.reduce((sum, u) => sum + u.amount, 0),
      });
      curr.setDate(curr.getDate() + 1);
    }

    return { kpi, data: sortedByRev, trendData };
  }

  async getOperationsReport(
    propertyId: string,
    startDate: Date,
    endDate: Date,
  ) {
    const [bookings, totalRooms, tasks] = await Promise.all([
      this.bookingRepo.find({
        where: {
          propertyId,
          checkIn: Between(startDate, endDate),
        },
        relations: ['rooms', 'rooms.room'],
      }),
      this.roomRepo.count({
        where: { roomType: { propertyId } },
      }),
      await this.getTasksForProperty(propertyId),
    ]);

    let totalCheckIn = 0;
    let totalCheckOut = 0;
    let sumOcc = 0;
    let days = 0;

    const data: any[] = [];
    const curr = new Date(startDate);
    while (curr <= endDate) {
      const dateStr = format(curr, 'yyyy-MM-dd');
      const dayBookings = bookings.filter(
        (b) => format(b.checkIn, 'yyyy-MM-dd') === dateStr,
      );
      const dayCheckIns = dayBookings.filter(
        (b) => b.status === BookingStatus.CHECKED_IN,
      ).length;
      const dayCheckOuts = dayBookings.filter(
        (b) => b.status === BookingStatus.CHECKED_OUT,
      ).length;

      const occ = totalRooms > 0 ? Math.min(100, (dayBookings.length / totalRooms) * 100) : 0;

      data.push({
        date: format(curr, 'dd/MM'),
        checkIn: dayCheckIns,
        checkOut: dayCheckOuts,
        occ: Math.round(occ),
      });

      totalCheckIn += dayCheckIns;
      totalCheckOut += dayCheckOuts;
      sumOcc += occ;
      days++;
      curr.setDate(curr.getDate() + 1);
    }

    const completedTasks = tasks.filter((task) => task.status === 'COMPLETED').length;
    const totalTasks = tasks.length;

    const kpi = {
      avgOcc: days > 0 ? Math.round(sumOcc / days) : 0,
      totalCheckIn,
      totalCheckOut,
      cleanPercent: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 100,
    };

    return { kpi, data };
  }

  async getReportSummary(propertyId: string, startDate: Date, endDate: Date) {
    const [revenueReport, paymentsReport, operationsReport] = await Promise.all([
      this.getRevenueReport(propertyId, startDate, endDate),
      this.getPaymentsReport(propertyId, startDate, endDate),
      this.getOperationsReport(propertyId, startDate, endDate),
    ]);

    return {
      revenue: revenueReport.kpi,
      payments: paymentsReport.kpi,
      operations: operationsReport.kpi,
    };
  }

  async exportRevenueReport(propertyId: string, startDate: Date, endDate: Date) {
    const revenueReport = await this.getRevenueReport(propertyId, startDate, endDate);
    const rows: ReportExportRow[] = (revenueReport.data || []).map((item: any) => ({
      date: item.date,
      type: 'Revenue',
      amount: item.total || 0,
      detail: `Revenue ${item.total || 0}`,
    }));

    return {
      filename: `revenue-${propertyId}-${format(startDate, 'yyyyMMdd')}-${format(endDate, 'yyyyMMdd')}.csv`,
      rows,
    };
  }

  async getPaymentsReport(propertyId: string, startDate: Date, endDate: Date) {
    const payments = await this.paymentRepo.find({
      where: {
        propertyId,
        createdAt: Between(startDate, endDate),
      },
    });

    // KPI: bank (TRANSFER), cash (CASH), card (CREDIT_CARD), debt (0 for now)
    const kpi = {
      bank: payments
        .filter((p) => p.method === PaymentMethod.TRANSFER)
        .reduce((sum, p) => sum + p.amount, 0),
      cash: payments
        .filter((p) => p.method === PaymentMethod.CASH)
        .reduce((sum, p) => sum + p.amount, 0),
      card: payments
        .filter((p) => p.method === PaymentMethod.CREDIT_CARD)
        .reduce((sum, p) => sum + p.amount, 0),
      debt: 0,
    };

    const data: any[] = [];
    const curr = new Date(startDate);
    while (curr <= endDate) {
      const dateStr = format(curr, 'yyyy-MM-dd');
      const dayPayments = payments.filter(
        (p) => format(p.createdAt, 'yyyy-MM-dd') === dateStr,
      );
      data.push({
        date: format(curr, 'dd/MM'),
        bank: dayPayments
          .filter((p) => p.method === PaymentMethod.TRANSFER)
          .reduce((sum, p) => sum + p.amount, 0),
        cash: dayPayments
          .filter((p) => p.method === PaymentMethod.CASH)
          .reduce((sum, p) => sum + p.amount, 0),
        card: dayPayments
          .filter((p) => p.method === PaymentMethod.CREDIT_CARD)
          .reduce((sum, p) => sum + p.amount, 0),
      });
      curr.setDate(curr.getDate() + 1);
    }

    return { kpi, data };
  }

  async getPerformanceReport(
    propertyId: string,
    startDate: Date,
    endDate: Date,
  ) {
    const [bookings, totalRooms] = await Promise.all([
      this.bookingRepo.find({
        where: {
          propertyId,
          checkIn: Between(startDate, endDate),
        },
        relations: ['rooms'],
      }),
      this.roomRepo.count({
        where: { roomType: { propertyId } },
      }),
    ]);

    let totalRoomRevenue = 0;
    let totalNights = 0;
    const totalBookings = bookings.length;

    bookings.forEach((b) => {
      totalRoomRevenue += b.totalAmount || 0;
      const nights = Math.max(
        1,
        Math.round(
          (new Date(b.checkOut).getTime() - new Date(b.checkIn).getTime()) /
          (1000 * 3600 * 24),
        ),
      );
      totalNights += nights;
    });

    const adr = totalBookings > 0 ? totalRoomRevenue / totalBookings : 0;
    const occ = totalRooms > 0 ? Math.min(100, (totalBookings / Math.max(1, totalRooms)) * 100) : 0;
    const revpar = totalRooms > 0 ? (adr * occ) / 100 : 0;
    const alos = totalBookings > 0 ? totalNights / totalBookings : 0;

    const kpi = {
      adr: Math.round(adr),
      revpar: Math.round(revpar),
      occ: Math.round(occ),
      alos: parseFloat(alos.toFixed(1)),
    };

    const data: any[] = [];
    const curr = new Date(startDate);
    while (curr <= endDate) {
      const dateStr = format(curr, 'yyyy-MM-dd');
      const dayBookings = bookings.filter(
        (b) => format(b.checkIn, 'yyyy-MM-dd') === dateStr,
      );
      const dayRev = dayBookings.reduce(
        (sum, b) => sum + (b.totalAmount || 0),
        0,
      );
      const dayAdr = dayBookings.length > 0 ? dayRev / dayBookings.length : 0;
      const dayOcc = totalRooms > 0 ? Math.min(100, (dayBookings.length / totalRooms) * 100) : 0;

      data.push({
        date: format(curr, 'dd/MM'),
        adr: Math.round(dayAdr),
        revpar: Math.round((dayAdr * dayOcc) / 100),
      });
      curr.setDate(curr.getDate() + 1);
    }

    return { kpi, data };
  }

  private async getTasksForProperty(propertyId: string) {
    return [] as Array<{ status: string }>;
  }

  private async getBookingsForMonth(propertyId: string, month: Date) {
    const start = new Date(month.getFullYear(), month.getMonth(), 1);
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59, 999);
    return this.bookingRepo.find({
      where: {
        propertyId,
        createdAt: Between(start, end),
      },
    });
  }
}
