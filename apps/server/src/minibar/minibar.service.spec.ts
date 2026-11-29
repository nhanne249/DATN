import { BadRequestException, NotFoundException } from '@nestjs/common';
import { MinibarService } from './minibar.service';
import { MinibarItem } from './entities/minibar-item.entity';
import {
  MinibarTransaction,
  MinibarTransactionType,
} from './entities/minibar-transaction.entity';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';

describe('MinibarService', () => {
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

  const manager = {
    findOne: jest.fn(),
    find: jest.fn(async () => [{ id: 'br-1', priceAtBooking: 500000 }]),
    getRepository: jest.fn(() => ({ createQueryBuilder: () => bookingRoomQb })),
    createQueryBuilder: jest.fn(totalsQb),
    create: jest.fn((_entity: unknown, value: unknown) => value),
    save: jest.fn(async (_entity: unknown, value: unknown) => value),
    update: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) => work(manager)),
  };
  const txExistsQb: any = {};
  for (const method of ['innerJoin', 'where', 'andWhere']) {
    txExistsQb[method] = jest.fn(() => txExistsQb);
  }
  txExistsQb.getExists = jest.fn();
  const itemRepo = { findOne: jest.fn(), remove: jest.fn() };
  const txRepo = { createQueryBuilder: jest.fn(() => txExistsQb), find: jest.fn() };
  const service = new MinibarService(itemRepo as any, txRepo as any, dataSource as any);
  const base = {
    propertyId: 'prop-1',
    itemId: 'item-1',
    quantity: 2,
    type: MinibarTransactionType.CONSUME,
  };
  const stay = {
    id: 'booking-1',
    checkIn: new Date('2026-11-01T07:00:00.000Z'),
    checkOut: new Date('2026-11-03T05:00:00.000Z'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    booking = null;
    sums = {};
  });

  describe('createTransaction', () => {
    it('rejects an item from another property', async () => {
      manager.findOne.mockResolvedValue(null);
      await expect(service.createTransaction(base, 'staff-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(manager.findOne).toHaveBeenCalledWith(MinibarItem, {
        where: { id: 'item-1', propertyId: 'prop-1' },
      });
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('requires the booking room to belong to the property and takes roomId from it', async () => {
      manager.findOne.mockResolvedValue({ id: 'item-1', price: 25000 });
      booking = { ...stay, status: BookingStatus.CHECKED_IN };

      bookingRoomQb.getOne.mockResolvedValueOnce(null);
      await expect(
        service.createTransaction({ ...base, bookingRoomId: 'br-foreign' }, 'staff-1'),
      ).rejects.toBeInstanceOf(NotFoundException);

      bookingRoomQb.getOne.mockResolvedValueOnce({ id: 'br-1', roomId: 'room-1', bookingId: 'booking-1' });
      await expect(
        service.createTransaction({ ...base, bookingRoomId: 'br-1', roomId: 'room-2' }, 'staff-1'),
      ).rejects.toBeInstanceOf(BadRequestException);

      bookingRoomQb.getOne.mockResolvedValueOnce({ id: 'br-1', roomId: 'room-1', bookingId: 'booking-1' });
      const tx: any = await service.createTransaction({ ...base, bookingRoomId: 'br-1' }, 'staff-1');
      expect(tx).toMatchObject({ roomId: 'room-1', unitPrice: 25000, totalPrice: 50000 });
    });

    it('bills consumption on the booking in the same transaction (also after checkout)', async () => {
      manager.findOne.mockResolvedValue({ id: 'item-1', price: 25000 });
      bookingRoomQb.getOne.mockResolvedValue({ id: 'br-1', roomId: 'room-1', bookingId: 'booking-1' });
      booking = { ...stay, status: BookingStatus.CHECKED_OUT, totalAmount: 1000000 };
      sums = { MinibarTransaction: 50000, Payment: 1000000 };

      await service.createTransaction({ ...base, bookingRoomId: 'br-1' }, 'staff-1');

      expect(manager.save).toHaveBeenCalledWith(
        MinibarTransaction,
        expect.objectContaining({ bookingRoomId: 'br-1', totalPrice: 50000 }),
      );
      // 2 nights × 500k + 50k minibar; the 1,000,000 already paid leaves the minibar due
      expect(manager.update).toHaveBeenCalledWith(
        Booking,
        { id: 'booking-1' },
        { totalAmount: 1050000, paidAmount: 1000000, remainingAmount: 50000 },
      );
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    });

    it.each([BookingStatus.CANCELLED, BookingStatus.NO_SHOW])(
      'refuses to bill a %s booking',
      async (status) => {
        manager.findOne.mockResolvedValue({ id: 'item-1', price: 25000 });
        bookingRoomQb.getOne.mockResolvedValue({ id: 'br-1', roomId: 'room-1', bookingId: 'booking-1' });
        booking = { ...stay, status };

        await expect(
          service.createTransaction({ ...base, bookingRoomId: 'br-1' }, 'staff-1'),
        ).rejects.toThrow(`Cannot add charges to a ${status} booking`);
        expect(manager.save).not.toHaveBeenCalled();
        expect(manager.update).not.toHaveBeenCalled();
      },
    );

    it('does not touch the booking for a restock', async () => {
      manager.findOne.mockResolvedValue({ id: 'item-1', price: 25000 });
      bookingRoomQb.getOne.mockResolvedValue({ id: 'br-1', roomId: 'room-1', bookingId: 'booking-1' });
      booking = { ...stay, status: BookingStatus.CANCELLED };

      const tx: any = await service.createTransaction(
        { ...base, type: MinibarTransactionType.RESTOCK, bookingRoomId: 'br-1' },
        'staff-1',
      );

      expect(tx).toMatchObject({ totalPrice: 0 });
      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    });
  });

  describe('deleteItem', () => {
    it('keeps an item whose consumption is billed on bookings', async () => {
      itemRepo.findOne.mockResolvedValue({ id: 'item-1', propertyId: 'prop-1' });
      txExistsQb.getExists.mockResolvedValueOnce(true);

      await expect(service.deleteItem('item-1', 'prop-1')).rejects.toThrow(
        'deactivate it instead',
      );
      expect(itemRepo.remove).not.toHaveBeenCalled();

      txExistsQb.getExists.mockResolvedValueOnce(false);
      await service.deleteItem('item-1', 'prop-1');
      expect(itemRepo.remove).toHaveBeenCalledWith({ id: 'item-1', propertyId: 'prop-1' });
    });
  });

  describe('findTransactions', () => {
    it('loads room and booking relations for history display', async () => {
      txRepo.find.mockResolvedValueOnce([]);
      await service.findTransactions('prop-1', 'room-1', 'br-1');
      expect(txRepo.find).toHaveBeenCalledWith({
        where: { propertyId: 'prop-1', roomId: 'room-1', bookingRoomId: 'br-1' },
        relations: ['item', 'staff', 'room', 'bookingRoom', 'bookingRoom.booking'],
        order: { createdAt: 'DESC' },
      });
    });
  });
});
