import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LaundryService } from './laundry.service';
import { LaundryOrder, LaundryStatus } from './entities/laundry-order.entity';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import { BookingRoom } from '../booking/entities/booking-room.entity';

describe('LaundryService', () => {
  const bookingRoomQb: any = {};
  for (const method of ['innerJoin', 'where', 'andWhere']) {
    bookingRoomQb[method] = jest.fn(() => bookingRoomQb);
  }
  bookingRoomQb.getOne = jest.fn();

  // Booking-totals queries (booking lock + Σ services / extras / payments)
  let booking: Partial<Booking> | null;
  let sums: Record<string, number>;
  const totalsQb = (entity: { name: string }) => {
    const qb: any = {};
    for (const method of ['select', 'where', 'andWhere', 'innerJoin', 'setLock']) {
      qb[method] = jest.fn(() => qb);
    }
    qb.getOne = jest.fn(async () => booking);
    qb.getRawOne = jest.fn(async () => ({ total: sums[entity.name] ?? 0 }));
    return qb;
  };

  let order: Partial<LaundryOrder> | null;
  const manager = {
    findOne: jest.fn(async (entity: { name: string }, options: any) => {
      if (entity === LaundryOrder) {
        // the locked read, then the read-back with relations
        return options.lock ? (order ? { ...order } : null) : { ...order, items: [] };
      }
      if (entity === BookingRoom) return { id: 'br-1', bookingId: 'booking-1' };
      return null;
    }),
    find: jest.fn(async () => [{ id: 'br-1', priceAtBooking: 500000 }]),
    getRepository: jest.fn(() => ({ createQueryBuilder: () => bookingRoomQb })),
    createQueryBuilder: jest.fn(totalsQb),
    create: jest.fn((_entity: unknown, value: unknown) => ({ ...(value as object) })),
    save: jest.fn(async (_entity: unknown, value: any) => ({ id: 'o-new', ...value })),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) => work(manager)),
  };
  const eventsGateway = { emitLaundryUpdated: jest.fn() };
  const service = new LaundryService({} as any, {} as any, dataSource as any, eventsGateway as any);
  const stay = {
    id: 'booking-1',
    checkIn: new Date('2026-11-01T07:00:00.000Z'),
    checkOut: new Date('2026-11-03T05:00:00.000Z'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    booking = null;
    sums = {};
    order = null;
  });

  const bookingUpdates = () =>
    manager.update.mock.calls.filter(([entity]) => entity === Booking);

  describe('updateStatus', () => {
    it('follows the status flow and stamps deliveredAt', async () => {
      order = { id: 'o1', propertyId: 'p1', status: LaundryStatus.DONE };
      const saved: any = await service.updateStatus(
        'o1',
        { status: LaundryStatus.DELIVERED },
        'staff-1',
        'p1',
      );

      expect(manager.findOne).toHaveBeenCalledWith(
        LaundryOrder,
        expect.objectContaining({
          where: { id: 'o1', propertyId: 'p1' },
          lock: { mode: 'pessimistic_write' },
        }),
      );
      expect(manager.save).toHaveBeenCalledWith(
        LaundryOrder,
        expect.objectContaining({
          status: LaundryStatus.DELIVERED,
          deliveredAt: expect.any(Date),
        }),
      );
      expect(saved).toMatchObject({ id: 'o1', items: [] });
      expect(bookingUpdates()).toHaveLength(0);
      expect(eventsGateway.emitLaundryUpdated).toHaveBeenCalledWith('p1', {
        orderId: 'o1',
        status: LaundryStatus.DELIVERED,
      });
    });

    it('rejects going back from DELIVERED', async () => {
      order = { id: 'o1', propertyId: 'p1', status: LaundryStatus.DELIVERED };
      await expect(
        service.updateStatus('o1', { status: LaundryStatus.PENDING }, 'staff-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('takes a cancelled order off the booking bill in the same transaction', async () => {
      order = {
        id: 'o1',
        propertyId: 'p1',
        bookingRoomId: 'br-1',
        status: LaundryStatus.PROCESSING,
        totalAmount: 80000,
      };
      booking = { ...stay, status: BookingStatus.CHECKED_IN, totalAmount: 1080000 };
      sums = { LaundryOrder: 0 }; // the order no longer counts once cancelled

      await service.updateStatus('o1', { status: LaundryStatus.CANCELLED }, 'staff-1', 'p1');

      expect(manager.save).toHaveBeenCalledWith(
        LaundryOrder,
        expect.objectContaining({ status: LaundryStatus.CANCELLED }),
      );
      expect(bookingUpdates()).toEqual([
        [
          Booking,
          { id: 'booking-1' },
          { totalAmount: 1000000, paidAmount: 0, remainingAmount: 1000000 },
        ],
      ]);
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    });

    it('leaves walk-in orders out of any booking', async () => {
      order = { id: 'o1', propertyId: 'p1', status: LaundryStatus.PENDING };
      await service.updateStatus('o1', { status: LaundryStatus.CANCELLED }, 'staff-1');
      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
      expect(bookingUpdates()).toHaveLength(0);
    });
  });

  describe('create', () => {
    const dto = {
      propertyId: 'p1',
      bookingRoomId: '7d3c1c1e-1111-4a4a-9b9b-000000000001',
      guestName: 'Nguyen Van A',
      items: [
        { description: 'Áo sơ mi', quantity: 2, pricePerUnit: 30000 },
        { description: 'Quần', quantity: 1, pricePerUnit: 20000 },
      ],
    };

    it('bills an order of a booking room on that booking', async () => {
      bookingRoomQb.getOne.mockResolvedValue({ id: dto.bookingRoomId, roomId: 'room-1', bookingId: 'booking-1' });
      booking = { ...stay, status: BookingStatus.CHECKED_IN };
      sums = { LaundryOrder: 80000 };

      await service.create(dto, 'staff-1');

      expect(manager.save).toHaveBeenCalledWith(
        LaundryOrder,
        expect.objectContaining({ roomId: 'room-1', totalAmount: 80000 }),
      );
      expect(bookingUpdates()).toEqual([
        [
          Booking,
          { id: 'booking-1' },
          { totalAmount: 1080000, paidAmount: 0, remainingAmount: 1080000 },
        ],
      ]);
    });

    it('rejects booking rooms of another property and closed bookings', async () => {
      bookingRoomQb.getOne.mockResolvedValueOnce(null);
      await expect(service.create(dto, 'staff-1')).rejects.toBeInstanceOf(NotFoundException);

      bookingRoomQb.getOne.mockResolvedValueOnce({ id: dto.bookingRoomId, roomId: 'room-1', bookingId: 'booking-1' });
      booking = { ...stay, status: BookingStatus.CANCELLED };
      await expect(service.create(dto, 'staff-1')).rejects.toThrow(
        'Cannot add charges to a CANCELLED booking',
      );
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('keeps walk-in orders separate', async () => {
      await service.create({ ...dto, bookingRoomId: undefined }, 'staff-1');
      expect(manager.save).toHaveBeenCalled();
      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('answers 400 (not 404) when deleting an order that is no longer pending', async () => {
      order = { id: 'o1', propertyId: 'p1', status: LaundryStatus.PROCESSING };
      await expect(service.delete('o1', 'p1')).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.delete).not.toHaveBeenCalled();
    });

    it('re-derives the booking totals when a billed order is deleted', async () => {
      order = { id: 'o1', propertyId: 'p1', bookingRoomId: 'br-1', status: LaundryStatus.PENDING };
      booking = { ...stay, status: BookingStatus.CONFIRMED };

      await service.delete('o1', 'p1');

      expect(manager.delete).toHaveBeenCalledWith(LaundryOrder, { id: 'o1' });
      expect(bookingUpdates()).toEqual([
        [
          Booking,
          { id: 'booking-1' },
          { totalAmount: 1000000, paidAmount: 0, remainingAmount: 1000000 },
        ],
      ]);
    });
  });
});
