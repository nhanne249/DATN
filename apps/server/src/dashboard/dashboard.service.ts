import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import { Room } from '../room/entities/room.entity';
import { FinanceService } from '../finance/finance.service';
import { format, subDays, eachDayOfInterval } from 'date-fns';

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(Room)
    private readonly roomRepo: Repository<Room>,
    private readonly financeService: FinanceService,
  ) {}

  async getSummary(propertyId: string, startDate?: Date, endDate?: Date) {
    const start = startDate
      ? new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 0, 0, 0, 0)
      : subDays(new Date(), 30);
    const endBase = endDate || new Date();
    const end = new Date(endBase.getFullYear(), endBase.getMonth(), endBase.getDate(), 23, 59, 59, 999);

    // 1. Fetch Bookings for the period
    const bookings = await this.bookingRepo.find({
      where: {
        propertyId,
        createdAt: Between(start, end),
      },
      relations: ['guest', 'rooms', 'rooms.room'],
    });

    // 2. Fetch all rooms to calculate occupancy
    // Rooms don't have propertyId directly, they are tied to RoomType
    const totalRooms = await this.roomRepo.count({
      where: {
        roomType: { propertyId },
      },
    });

    // 3. Calculate Totals
    const totalRevenue = bookings
      .filter((b) => b.status !== BookingStatus.CANCELLED)
      .reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);

    const paidRevenue = bookings
      .filter((b) => b.status !== BookingStatus.CANCELLED)
      .reduce((sum, b) => sum + (Number(b.paidAmount) || 0), 0);

    const totalNights = bookings
      .filter((b) => b.status !== BookingStatus.CANCELLED)
      .reduce((sum, b) => {
        const nights = Math.max(
          1,
          Math.round(
            (new Date(b.checkOut).getTime() - new Date(b.checkIn).getTime()) /
              (1000 * 3600 * 24),
          ),
        );
        return sum + nights;
      }, 0);

    const daysInRange = Math.max(
      1,
      Math.ceil((end.getTime() - start.getTime()) / (1000 * 3600 * 24)) + 1,
    );
    const totalRoomNights = totalRooms * daysInRange;
    const occupancyRate =
      totalRoomNights > 0
        ? Math.round((totalNights / totalRoomNights) * 100)
        : 0;
    const revPar =
      totalRoomNights > 0 ? Math.round(totalRevenue / totalRoomNights) : 0;

    // 4. Generate Chart Data
    const days = eachDayOfInterval({ start, end });
    const chartData = days.map((day) => {
      const dayStr = format(day, 'yyyy-MM-dd');
      const dayBookings = bookings.filter(
        (b) => format(new Date(b.createdAt), 'yyyy-MM-dd') === dayStr,
      );
      const dayRevenue = dayBookings.reduce(
        (sum, b) => sum + (Number(b.totalAmount) || 0),
        0,
      );

      return {
        date: format(day, 'dd/MM'),
        revenue: dayRevenue,
        occupancy:
          totalRooms > 0
            ? Math.round((dayBookings.length / totalRooms) * 100)
            : 0,
      };
    });

    // 5. Room Status Tabs & Table Data
    const tableData = bookings.map((b) => {
      const nights = Math.max(
        1,
        Math.round(
          (new Date(b.checkOut).getTime() - new Date(b.checkIn).getTime()) /
            (1000 * 3600 * 24),
        ),
      );
      return {
        id: b.id,
        code: b.bookingCode,
        rooms: (b as any).rooms?.[0]?.room?.roomNumber || 'N/A',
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
        { label: 'SL Khách', value: bookings.length },
        { label: 'Đêm phòng', value: totalNights },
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
