import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  Between,
  In,
  LessThanOrEqual,
  MoreThan,
  Not,
} from 'typeorm';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import { Room } from '../room/entities/room.entity';
import { FinanceService } from '../finance/finance.service';
import {
  countNights,
  endOfVnDay,
  startOfVnDay,
} from '../common/utils/date.util';
import {
  NON_OCCUPYING_STATUSES,
  buildStayStats,
  dayLabel,
  isOccupying,
  percent,
  roomlessRoomCharges,
  sumByVnDay,
  sumValues,
  toAmount,
  vnDayKeys,
} from './stay-stats.util';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(Room)
    private readonly roomRepo: Repository<Room>,
    private readonly financeService: FinanceService,
  ) {}

  /**
   * Bookings *made* in the window drive the sales figures, table and status tabs;
   * occupancy, room-nights and RevPAR come from stays overlapping the window.
   */
  async getSummary(propertyId: string, startDate?: Date, endDate?: Date) {
    // Whole Vietnam days: [00:00 of the start day, 23:59:59.999 of the end day]
    const end = endOfVnDay(endDate ?? new Date());
    const start = startOfVnDay(
      startDate ?? new Date(end.getTime() - 30 * DAY_MS),
    );
    if (start > end) {
      throw new BadRequestException('startDate must not be after endDate');
    }
    if (end.getTime() - start.getTime() > 732 * DAY_MS) {
      throw new BadRequestException('Date range must not exceed 732 days');
    }

    const [bookings, stays, totalRooms] = await Promise.all([
      this.bookingRepo.find({
        where: {
          propertyId,
          createdAt: Between(start, end),
        },
        relations: ['guest', 'rooms', 'rooms.room'],
        order: { createdAt: 'DESC' },
      }),
      this.bookingRepo.find({
        where: {
          propertyId,
          status: Not(In(NON_OCCUPYING_STATUSES)),
          checkIn: LessThanOrEqual(end),
          checkOut: MoreThan(start),
        },
        relations: ['rooms'],
      }),
      // Rooms don't have propertyId directly, they are tied to RoomType
      this.roomRepo.count({
        where: { roomType: { propertyId, isActive: true } },
      }),
    ]);

    const days = vnDayKeys(start, end);
    // RevPAR is a room metric: room charges only (no services / minibar / laundry / rentals)
    const { roomNightsByDay, roomRevenueByDay } = buildStayStats(
      stays,
      days,
      await roomlessRoomCharges(this.bookingRepo.manager, stays),
    );
    const occupiedRoomNights = sumValues(roomNightsByDay);
    const totalRoomNights = totalRooms * days.length;
    const occupancyRate = Math.round(
      percent(occupiedRoomNights, totalRoomNights),
    );
    const revPar =
      totalRoomNights > 0
        ? Math.round(sumValues(roomRevenueByDay) / totalRoomNights)
        : 0;

    const activeBookings = bookings.filter(isOccupying);
    const totalRevenue = activeBookings.reduce(
      (sum, b) => sum + toAmount(b.totalAmount),
      0,
    );
    const paidRevenue = activeBookings.reduce(
      (sum, b) => sum + toAmount(b.paidAmount),
      0,
    );
    const guestCount = activeBookings.reduce(
      (sum, b) => sum + toAmount(b.adults) + toAmount(b.children),
      0,
    );

    const bookedRevenueByDay = sumByVnDay(
      activeBookings,
      (b) => b.createdAt,
      (b) => b.totalAmount,
    );
    const chartData = days.map((day) => ({
      date: dayLabel(day),
      revenue: bookedRevenueByDay.get(day) ?? 0,
      occupancy: Math.round(percent(roomNightsByDay.get(day) ?? 0, totalRooms)),
    }));

    // 5. Room Status Tabs & Table Data
    const tableData = bookings.map((b) => {
      const nights = countNights(b.checkIn, b.checkOut);
      const roomNumbers = (b.rooms ?? [])
        .map((br) => br.room?.roomNumber)
        .filter((num): num is string => Boolean(num));
      return {
        id: b.id,
        code: b.bookingCode,
        rooms: roomNumbers.length ? roomNumbers.join(', ') : null,
        guestName: b.guest?.name || 'Anonymous',
        source: b.source || 'Direct',
        nights,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
        totalAmount: b.totalAmount,
        tabs: [b.status.toLowerCase()],
      };
    });

    return {
      kpiCards: [
        {
          label: 'Tổng doanh thu',
          value: totalRevenue,
          icon: 'DollarSign',
          color: 'from-blue-600 to-indigo-600',
        },
        {
          label: 'Tỷ lệ lấp đầy',
          value: `${occupancyRate}%`,
          icon: 'BarChart3',
          color: 'from-emerald-600 to-teal-600',
        },
        {
          label: 'RevPAR',
          value: revPar,
          icon: 'TrendingUp',
          color: 'from-orange-600 to-amber-600',
        },
      ],
      subKpis: [
        { label: 'Đã thanh toán', value: paidRevenue },
        { label: 'Chưa thanh toán', value: totalRevenue - paidRevenue },
        { label: 'SL Đặt phòng', value: bookings.length },
        { label: 'SL Khách', value: guestCount },
        { label: 'Đêm phòng', value: occupiedRoomNights },
        {
          label: 'Tỷ lệ hủy',
          value: (() => {
            const cancelledCount = bookings.filter(
              (b) => b.status === BookingStatus.CANCELLED,
            ).length;
            return bookings.length > 0
              ? `${Math.round((cancelledCount / bookings.length) * 100)}%`
              : '0%';
          })(),
        },
      ],
      chartData,
      roomStatusTabs: [
        {
          key: 'confirmed',
          label: 'Xác nhận',
          count: bookings.filter((b) => b.status === BookingStatus.CONFIRMED)
            .length,
        },
        {
          key: 'checked_in',
          label: 'Đang ở',
          count: bookings.filter((b) => b.status === BookingStatus.CHECKED_IN)
            .length,
        },
        {
          key: 'checked_out',
          label: 'Đã trả',
          count: bookings.filter((b) => b.status === BookingStatus.CHECKED_OUT)
            .length,
        },
        {
          key: 'pending',
          label: 'Chờ xử lý',
          count: bookings.filter((b) => b.status === BookingStatus.PENDING)
            .length,
        },
      ],
      tableData,
    };
  }
}
