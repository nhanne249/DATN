import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import { computeRoomCharge } from '../booking/booking-helpers';
import {
  buildStayStats,
  roomlessRoomCharges,
  sumValues,
} from './stay-stats.util';

jest.mock('../booking/booking-helpers', () => ({
  ...jest.requireActual('../booking/booking-helpers'),
  computeRoomCharge: jest.fn(),
}));

const booking = (overrides: Partial<Booking>): Booking =>
  ({
    id: 'b1',
    status: BookingStatus.CONFIRMED,
    // 14:00 Jan 10 → 12:00 Jan 12 (Vietnam time): nights of Jan 10 and Jan 11
    checkIn: new Date('2026-01-10T07:00:00.000Z'),
    checkOut: new Date('2026-01-12T05:00:00.000Z'),
    totalAmount: 0,
    rooms: [],
    ...overrides,
  }) as unknown as Booking;

describe('stay stats', () => {
  const days = ['2026-01-10', '2026-01-11'];

  it('earns the nightly room prices only, never services or extras', () => {
    const stats = buildStayStats(
      [
        booking({
          // 2 rooms × 2 nights = 1,000 of rooms + 600 of minibar / services
          totalAmount: 1600,
          rooms: [
            { priceAtBooking: '300.00' },
            { priceAtBooking: 200 },
          ] as unknown as Booking['rooms'],
        }),
      ],
      days,
    );

    expect(sumValues(stats.roomNightsByDay)).toBe(4);
    expect(sumValues(stats.roomRevenueByDay)).toBe(1000);
    expect(stats.roomRevenueByDay.get('2026-01-10')).toBe(500);
  });

  it('earns rooms sold but not placed yet without counting them as occupied', () => {
    const stats = buildStayStats(
      [
        booking({
          rooms: [{ priceAtBooking: 300 }] as unknown as Booking['rooms'],
          unassignedRooms: [
            { roomTypeId: 'rt', label: 'Deluxe', nightly: 200 },
          ],
        }),
      ],
      days,
    );

    expect(sumValues(stats.roomNightsByDay)).toBe(2);
    expect(sumValues(stats.roomRevenueByDay)).toBe(1000);
  });

  it('spreads the agreed room amount of a booking without rooms over its nights', () => {
    const stats = buildStayStats(
      [booking({ id: 'roomless', totalAmount: 999 })],
      days,
      new Map([['roomless', 800]]),
    );

    expect(sumValues(stats.roomNightsByDay)).toBe(2);
    expect([...stats.roomRevenueByDay.values()]).toEqual([400, 400]);
  });

  it('looks up the room charge only for occupying bookings without rooms', async () => {
    jest.mocked(computeRoomCharge).mockResolvedValue(750);
    const manager = {} as never;

    const charges = await roomlessRoomCharges(manager, [
      booking({ id: 'roomless' }),
      booking({ id: 'cancelled', status: BookingStatus.CANCELLED }),
      booking({
        id: 'assigned',
        rooms: [{ priceAtBooking: 100 }] as unknown as Booking['rooms'],
      }),
    ]);

    expect(computeRoomCharge).toHaveBeenCalledTimes(1);
    expect(charges).toEqual(new Map([['roomless', 750]]));
  });
});
