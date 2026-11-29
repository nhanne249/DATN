import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BookingService } from './booking.service';
import { Booking, BookingStatus } from './entities/booking.entity';
import { BookingRoom } from './entities/booking-room.entity';
import { Payment, PaymentMethod } from './entities/payment.entity';
import { Service } from './entities/service.entity';
import { ServiceUsage } from './entities/service-usage.entity';
import {
  MinibarTransaction,
  MinibarTransactionType,
} from '../minibar/entities/minibar-transaction.entity';
import { LaundryStatus } from '../laundry/entities/laundry-order.entity';
import { Room, RoomStatus } from '../room/entities/room.entity';
import { TaskType } from '../task/entities/task.entity';
import { RentalStatus } from '../rental/entities/vehicle-rental.entity';
import {
  addBookingCharge,
  assertStatusTransition,
  computeRoomCharge,
  getExtraCharges,
  recalculateBookingTotals,
  toDateKey,
  vnDateAtTime,
} from './booking-helpers';

type ExtraEntity = 'MinibarTransaction' | 'LaundryOrder' | 'VehicleRental';

type Scenario = {
  booking?: Partial<Booking> | null;
  lockedRooms?: Array<{ id: string; roomNumber: string; status?: RoomStatus }>;
  busyRoomIds?: string[];
  bookingRooms?: Array<Partial<BookingRoom>>;
  serviceTotal?: number;
  paidTotal?: number;
  /** Σ minibar / laundry / rental charges returned by the extra-charge queries */
  extras?: Partial<Record<ExtraEntity, number>>;
  /** Rooms with an open housekeeping task */
  dirtyRoomIds?: string[];
};

const vn = (local: string) => new Date(`${local}+07:00`);

describe('BookingService', () => {
  let service: BookingService;
  let scenario: Scenario;

  const queryBuilderFor = (entityName: string) => {
    const qb: Record<string, jest.Mock> = {};
    for (const method of [
      'select',
      'addSelect',
      'where',
      'andWhere',
      'orderBy',
      'setLock',
      'innerJoin',
      'distinct',
    ]) {
      qb[method] = jest.fn(() => qb);
    }
    qb.getOne = jest.fn(() =>
      Promise.resolve(scenario.booking ? { ...scenario.booking } : null),
    );
    // lockPropertyRooms: honour the `room.id IN (:...roomIds)` filter
    qb.getMany = jest.fn(() => {
      const calls = qb.andWhere.mock.calls as Array<[string, unknown?]>;
      const filter = calls.find(([clause]) =>
        clause.startsWith('room.id IN'),
      )?.[1] as { roomIds: string[] } | undefined;
      const rooms = scenario.lockedRooms ?? [];
      return Promise.resolve(
        filter ? rooms.filter((r) => filter.roomIds.includes(r.id)) : rooms,
      );
    });
    qb.getRawMany = jest.fn(() =>
      Promise.resolve(
        (
          (entityName === 'Task'
            ? scenario.dirtyRoomIds
            : scenario.busyRoomIds) ?? []
        ).map((roomId) => ({ roomId })),
      ),
    );
    qb.getRawOne = jest.fn(() => {
      if (entityName === 'Payment')
        return Promise.resolve({ total: scenario.paidTotal ?? 0 });
      if (entityName === 'ServiceUsage')
        return Promise.resolve({ total: scenario.serviceTotal ?? 0 });
      return Promise.resolve({
        total: scenario.extras?.[entityName as ExtraEntity] ?? 0,
      });
    });
    return qb;
  };

  const manager = {
    createQueryBuilder: jest.fn((entity: { name: string }) =>
      queryBuilderFor(entity.name),
    ),
    find: jest.fn((entity: { name: string }) => {
      if (entity.name === 'BookingRoom')
        return Promise.resolve(scenario.bookingRooms ?? []);
      if (entity.name === 'Room') {
        return Promise.resolve(
          (scenario.lockedRooms ?? []).filter((r) =>
            scenario.busyRoomIds?.includes(r.id),
          ),
        );
      }
      return Promise.resolve([]);
    }),
    findOne: jest.fn((): Promise<unknown> => Promise.resolve(null)),
    exists: jest.fn(() => Promise.resolve(true)),
    count: jest.fn(() => Promise.resolve(0)),
    create: jest.fn((_entity: unknown, value: Record<string, unknown>) => ({
      ...value,
    })),
    save: jest.fn((...args: unknown[]) => {
      const value = (args.length > 1 ? args[1] : args[0]) as
        | Record<string, unknown>
        | Record<string, unknown>[];
      return Promise.resolve(
        Array.isArray(value) ? value : { id: 'new-id', ...value },
      );
    }),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const dataSource = {
    manager,
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };
  const bookingRepo = {
    findOne: jest.fn(() =>
      Promise.resolve({
        id: 'booking-1',
        bookingCode: 'BK-TEST',
        totalAmount: 0,
        rooms: [],
      }),
    ),
    exists: jest.fn(() => Promise.resolve(true)),
  };
  const emptyRepo = {};

  beforeEach(async () => {
    jest.clearAllMocks();
    scenario = {};
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(Booking), useValue: bookingRepo },
        { provide: getRepositoryToken(BookingRoom), useValue: emptyRepo },
        { provide: getRepositoryToken(Payment), useValue: emptyRepo },
        { provide: getRepositoryToken(Service), useValue: emptyRepo },
        { provide: getRepositoryToken(ServiceUsage), useValue: emptyRepo },
        {
          provide: getRepositoryToken(MinibarTransaction),
          useValue: emptyRepo,
        },
      ],
    }).compile();
    service = module.get(BookingService);
  });

  /** BookingRoom queries with a date-overlap clause, i.e. availability checks. */
  const availabilityQueries = () =>
    manager.createQueryBuilder.mock.calls.flatMap(([entity], i) => {
      if (entity !== (BookingRoom as unknown)) return [];
      const qb = manager.createQueryBuilder.mock.results[i]?.value as
        | Record<string, jest.Mock>
        | undefined;
      const overlaps = qb?.andWhere.mock.calls.some(([clause]) =>
        String(clause).includes('b.checkIn < :checkOut'),
      );
      return overlaps ? [qb] : [];
    });

  const savedOf = (entityName: string) =>
    manager.create.mock.calls
      .filter(([entity]) => (entity as { name: string }).name === entityName)
      .map(([, v]) => v);

  describe('create', () => {
    const dto = {
      guestId: 'guest-1',
      propertyId: 'property-1',
      checkIn: '2026-11-01T07:00:00.000Z',
      checkOut: '2026-11-03T05:00:00.000Z',
      rooms: [{ roomId: 'room-101', priceAtBooking: 500000 }],
    };

    it('rejects a reversed stay before touching the database', async () => {
      await expect(
        service.create({
          ...dto,
          checkIn: dto.checkOut,
          checkOut: dto.checkIn,
        }),
      ).rejects.toThrow('checkOut must be after checkIn');
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('rejects rooms of another property', async () => {
      scenario.lockedRooms = [];
      await expect(service.create(dto)).rejects.toThrow(
        'do not belong to this property',
      );
    });

    it('locks the rooms, then rejects an overlapping stay', async () => {
      scenario.lockedRooms = [{ id: 'room-101', roomNumber: '101' }];
      scenario.busyRoomIds = ['room-101'];

      await expect(service.create(dto)).rejects.toThrow(
        'Room 101 is already booked',
      );
      const roomLock = manager.createQueryBuilder.mock.results[0].value;
      expect(roomLock.setLock).toHaveBeenCalledWith('pessimistic_write');
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('charges countNights × nightly prices and generates a code', async () => {
      scenario.lockedRooms = [{ id: 'room-101', roomNumber: '101' }];

      await service.create(dto);

      expect(savedOf('Booking')[0]).toMatchObject({
        totalAmount: 1000000,
        remainingAmount: 1000000,
        paidAmount: 0,
        bookingCode: expect.stringMatching(/^BK-[A-Z2-9]{8}$/),
      });
      expect(savedOf('BookingRoom')).toEqual([
        { bookingId: 'new-id', roomId: 'room-101', priceAtBooking: 500000 },
      ]);
      expect(
        manager.update.mock.calls.filter(([entity]) => entity === Room),
      ).toEqual([]);
    });

    it('occupies the rooms of a walk-in created as CHECKED_IN', async () => {
      scenario.lockedRooms = [
        { id: 'room-101', roomNumber: '101', status: RoomStatus.CLEANING },
      ];

      await service.create({ ...dto, status: BookingStatus.CHECKED_IN });

      expect(manager.update).toHaveBeenCalledWith(Room, expect.anything(), {
        status: RoomStatus.OCCUPIED,
      });
    });
  });

  describe('update', () => {
    const checkedIn = {
      id: 'booking-1',
      propertyId: 'property-1',
      guestId: 'guest-1',
      status: BookingStatus.CHECKED_IN,
      checkIn: vn('2026-11-01T14:00:00'),
      checkOut: vn('2026-11-05T12:00:00'),
      totalAmount: 2100000,
    };

    it('enforces the status machine', async () => {
      scenario.booking = { ...checkedIn, status: BookingStatus.CHECKED_OUT };
      await expect(
        service.update('booking-1', { status: BookingStatus.CONFIRMED }),
      ).rejects.toThrow('its status can no longer be changed');

      scenario.booking = { ...checkedIn, status: BookingStatus.PENDING };
      await expect(
        service.update('booking-1', { status: BookingStatus.CHECKED_OUT }),
      ).rejects.toBeInstanceOf(BadRequestException);

      scenario.booking = { ...checkedIn };
      await expect(
        service.update('booking-1', { status: BookingStatus.CANCELLED }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('recomputes the room charge on early checkout without re-checking availability', async () => {
      scenario.booking = { ...checkedIn };
      scenario.bookingRooms = [
        { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
      ];
      scenario.lockedRooms = [{ id: 'room-101', roomNumber: '101' }];
      scenario.serviceTotal = 100000;
      scenario.paidTotal = 300000;

      await service.update('booking-1', {
        status: BookingStatus.CHECKED_OUT,
        checkOut: vn('2026-11-03T10:00:00').toISOString(),
      });

      // 2 nights × 500k + 100k services; 300k already paid
      expect(manager.update).toHaveBeenCalledWith(
        Booking,
        { id: 'booking-1' },
        {
          totalAmount: 1100000,
          paidAmount: 300000,
          remainingAmount: 800000,
        },
      );
      const savedBooking = manager.save.mock.calls.find(
        ([entity]) => entity === Booking,
      )?.[1];
      expect(savedBooking).toMatchObject({
        status: BookingStatus.CHECKED_OUT,
        actualCheckOut: expect.any(Date),
      });
      expect(availabilityQueries()).toHaveLength(0);
    });

    it('keeps minibar, laundry and rental charges in the total on early checkout', async () => {
      scenario.booking = { ...checkedIn };
      scenario.bookingRooms = [
        { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
      ];
      scenario.lockedRooms = [{ id: 'room-101', roomNumber: '101' }];
      scenario.serviceTotal = 100000;
      scenario.paidTotal = 300000;
      scenario.extras = {
        MinibarTransaction: 50000,
        LaundryOrder: 80000,
        VehicleRental: 200000,
      };

      await service.update('booking-1', {
        status: BookingStatus.CHECKED_OUT,
        checkOut: vn('2026-11-03T10:00:00').toISOString(),
      });

      // 2 nights × 500k + 100k services + 330k extras; 300k already paid
      expect(manager.update).toHaveBeenCalledWith(
        Booking,
        { id: 'booking-1' },
        {
          totalAmount: 1430000,
          paidAmount: 300000,
          remainingAmount: 1130000,
        },
      );
    });

    it('re-checks availability when the stay is extended', async () => {
      scenario.booking = { ...checkedIn };
      scenario.bookingRooms = [
        { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
      ];
      scenario.lockedRooms = [{ id: 'room-101', roomNumber: '101' }];
      scenario.busyRoomIds = ['room-101'];

      await expect(
        service.update('booking-1', {
          checkOut: vn('2026-11-07T12:00:00').toISOString(),
        }),
      ).rejects.toThrow('Room 101 is already booked');
    });

    it('records a late checkout even when the room is booked right after', async () => {
      scenario.booking = { ...checkedIn };
      scenario.bookingRooms = [
        { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
      ];
      scenario.lockedRooms = [{ id: 'room-101', roomNumber: '101' }];
      scenario.busyRoomIds = ['room-101'];

      await service.update('booking-1', {
        status: BookingStatus.CHECKED_OUT,
        checkOut: vn('2026-11-05T14:30:00').toISOString(),
      });

      expect(availabilityQueries()).toHaveLength(0);
      const savedBooking = manager.save.mock.calls.find(
        ([entity]) => entity === Booking,
      )?.[1] as Partial<Booking>;
      expect(savedBooking.status).toBe(BookingStatus.CHECKED_OUT);
    });

    it('checks a mid-stay room move from now on, not over the nights already spent', async () => {
      jest.useFakeTimers({ now: vn('2026-11-03T15:00:00') });
      try {
        scenario.booking = { ...checkedIn };
        scenario.bookingRooms = [
          { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
        ];
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
          { id: 'room-102', roomNumber: '102', status: RoomStatus.AVAILABLE },
        ];

        await service.update('booking-1', { roomId: 'room-102' });

        const queries = availabilityQueries();
        expect(queries).toHaveLength(1);
        expect(queries[0]?.andWhere).toHaveBeenCalledWith(
          'b.checkOut > :checkIn',
          {
            checkIn: vn('2026-11-03T15:00:00'),
          },
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('addRoom places a sold-but-unassigned room at its sold price', async () => {
      scenario.booking = {
        ...checkedIn,
        status: BookingStatus.CONFIRMED,
        unassignedRooms: [
          { roomTypeId: 'rt-dlx', label: 'Deluxe', nightly: 700000 },
        ],
      };
      scenario.bookingRooms = [
        { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
      ];
      scenario.lockedRooms = [
        { id: 'room-101', roomNumber: '101' },
        { id: 'room-102', roomNumber: '102' },
      ];
      manager.findOne.mockResolvedValueOnce({
        id: 'room-102',
        roomTypeId: 'rt-dlx',
        roomType: { basePrice: 900000 },
      });

      await service.update('booking-1', { roomId: 'room-102', addRoom: true });

      expect(savedOf('BookingRoom')).toEqual([
        { bookingId: 'booking-1', roomId: 'room-102', priceAtBooking: 700000 },
      ]);
      const savedBooking = manager.save.mock.calls.find(
        ([entity]) => entity === Booking,
      )?.[1] as Partial<Booking>;
      expect(savedBooking.unassignedRooms).toEqual([]);
      // the existing room is untouched: no reassignment
      expect(
        manager.save.mock.calls.filter(([entity]) => entity === BookingRoom),
      ).toEqual([]);
    });

    it('only checks the added nights when a stay is extended', async () => {
      scenario.booking = { ...checkedIn };
      scenario.bookingRooms = [
        { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
      ];
      scenario.lockedRooms = [{ id: 'room-101', roomNumber: '101' }];

      await service.update('booking-1', {
        checkOut: vn('2026-11-06T12:00:00').toISOString(),
      });

      const queries = availabilityQueries();
      expect(queries).toHaveLength(1);
      expect(queries[0]?.andWhere).toHaveBeenCalledWith(
        'b.checkOut > :checkIn',
        {
          checkIn: checkedIn.checkOut,
        },
      );
      expect(queries[0]?.andWhere).toHaveBeenCalledWith(
        'b.checkIn < :checkOut',
        {
          checkOut: vn('2026-11-06T12:00:00'),
        },
      );
    });

    it('bills a room added to an in-house stay for the remaining nights only', async () => {
      jest.useFakeTimers({ now: vn('2026-11-03T15:00:00') });
      try {
        scenario.booking = { ...checkedIn, unassignedRooms: [] };
        scenario.bookingRooms = [
          { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
        ];
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
          { id: 'room-102', roomNumber: '102', status: RoomStatus.AVAILABLE },
        ];
        manager.findOne.mockResolvedValueOnce({
          id: 'room-102',
          roomTypeId: 'rt-std',
          roomType: { basePrice: 1000000 },
        });

        await service.update('booking-1', {
          roomId: 'room-102',
          addRoom: true,
        });

        // 4-night stay, room used for the last 2 nights: 2 × 1M spread over 4 nights
        expect(savedOf('BookingRoom')).toEqual([
          {
            bookingId: 'booking-1',
            roomId: 'room-102',
            priceAtBooking: 500000,
          },
        ]);
      } finally {
        jest.useRealTimers();
      }
    });

    it('rejects addRoom combined with bookingRoomId', async () => {
      scenario.booking = { ...checkedIn };
      await expect(
        service.update('booking-1', {
          roomId: 'room-102',
          bookingRoomId: 'br-1',
          addRoom: true,
        }),
      ).rejects.toThrow('addRoom needs roomId');
    });

    it('assigns a first room at the room type base price', async () => {
      scenario.booking = {
        ...checkedIn,
        status: BookingStatus.CONFIRMED,
        totalAmount: 0,
      };
      scenario.bookingRooms = [];
      scenario.lockedRooms = [{ id: 'room-202', roomNumber: '202' }];
      manager.findOne.mockResolvedValueOnce({
        id: 'room-202',
        roomType: { basePrice: 700000 },
      } as never);

      await service.update('booking-1', { roomId: 'room-202' });

      expect(savedOf('BookingRoom')).toEqual([
        { bookingId: 'booking-1', roomId: 'room-202', priceAtBooking: 700000 },
      ]);
    });

    it('refuses date changes on terminal bookings', async () => {
      scenario.booking = { ...checkedIn, status: BookingStatus.CANCELLED };
      await expect(
        service.update('booking-1', {
          checkIn: vn('2026-11-02T14:00:00').toISOString(),
        }),
      ).rejects.toThrow(
        'Cannot change the dates, rooms or guest of a CANCELLED booking',
      );
    });

    it('returns 404 outside the caller property', async () => {
      scenario.booking = null;
      await expect(
        service.update('booking-1', { notes: 'x' }, 'property-2'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    describe('room statuses', () => {
      const roomStatusUpdates = () =>
        manager.update.mock.calls
          .filter(([entity]) => entity === Room)
          .map(([, , values]) => (values as { status: RoomStatus }).status);

      beforeEach(() => {
        scenario.bookingRooms = [
          { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
        ];
      });

      it('marks the rooms OCCUPIED on check-in', async () => {
        scenario.booking = { ...checkedIn, status: BookingStatus.CONFIRMED };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.AVAILABLE },
        ];
        await service.update('booking-1', { status: BookingStatus.CHECKED_IN });
        expect(roomStatusUpdates()).toEqual([RoomStatus.OCCUPIED]);
      });

      it('refuses to check in to a room under maintenance', async () => {
        scenario.booking = { ...checkedIn, status: BookingStatus.CONFIRMED };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.MAINTENANCE },
        ];
        await expect(
          service.update('booking-1', { status: BookingStatus.CHECKED_IN }),
        ).rejects.toThrow('room 101 is under maintenance');
      });

      it('refuses a room another checked-in booking still holds', async () => {
        scenario.booking = { ...checkedIn, status: BookingStatus.CONFIRMED };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
        ];
        scenario.busyRoomIds = ['room-101'];
        await expect(
          service.update('booking-1', { status: BookingStatus.CHECKED_IN }),
        ).rejects.toThrow('Room 101 is still occupied');
      });

      it('sends the rooms to housekeeping on checkout', async () => {
        scenario.booking = { ...checkedIn };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
        ];
        await service.update('booking-1', {
          status: BookingStatus.CHECKED_OUT,
        });
        expect(roomStatusUpdates()).toEqual([RoomStatus.CLEANING]);
        expect(savedOf('Task')).toEqual([
          expect.objectContaining({
            roomId: 'room-101',
            bookingId: 'booking-1',
            type: TaskType.HOUSEKEEPING,
          }),
        ]);
      });

      it('frees the rooms when the check-in is undone', async () => {
        scenario.booking = { ...checkedIn };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
        ];
        await service.update('booking-1', { status: BookingStatus.CONFIRMED });
        expect(roomStatusUpdates()).toEqual([RoomStatus.AVAILABLE]);
        expect(savedOf('Task')).toEqual([]);
      });

      it('puts a dirty room back to CLEANING when the check-in is undone', async () => {
        scenario.booking = { ...checkedIn };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
        ];
        scenario.dirtyRoomIds = ['room-101'];
        await service.update('booking-1', { status: BookingStatus.CONFIRMED });
        expect(roomStatusUpdates()).toEqual([RoomStatus.CLEANING]);
      });

      it('moves a checked-in guest: new room OCCUPIED, old room cleaned', async () => {
        scenario.booking = { ...checkedIn };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
          { id: 'room-102', roomNumber: '102', status: RoomStatus.AVAILABLE },
        ];
        await service.update('booking-1', { roomId: 'room-102' });
        expect(roomStatusUpdates()).toEqual([
          RoomStatus.OCCUPIED,
          RoomStatus.CLEANING,
        ]);
        expect(savedOf('Task')).toEqual([
          expect.objectContaining({ roomId: 'room-101' }),
        ]);
      });

      it('refuses to move a checked-in guest into an occupied room', async () => {
        scenario.booking = { ...checkedIn };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.OCCUPIED },
          { id: 'room-102', roomNumber: '102', status: RoomStatus.OCCUPIED },
        ];
        await expect(
          service.update('booking-1', { roomId: 'room-102' }),
        ).rejects.toThrow('Cannot move the guest to room 102');
      });

      it('leaves room statuses alone for bookings that are not in house', async () => {
        scenario.booking = { ...checkedIn, status: BookingStatus.CONFIRMED };
        scenario.lockedRooms = [
          { id: 'room-101', roomNumber: '101', status: RoomStatus.AVAILABLE },
        ];
        await service.update('booking-1', { status: BookingStatus.CANCELLED });
        expect(roomStatusUpdates()).toEqual([]);
      });
    });
  });

  describe('addPayment', () => {
    const booking = {
      id: 'booking-1',
      propertyId: 'property-1',
      status: BookingStatus.CONFIRMED,
      totalAmount: 1000000,
    };

    it('rejects payments above the remaining balance', async () => {
      scenario.booking = booking;
      scenario.paidTotal = 800000;
      await expect(
        service.addPayment('booking-1', {
          amount: 300000,
          paymentMethod: 'CASH',
        }),
      ).rejects.toThrow('exceeds the remaining balance (200000)');
    });

    it('rejects payments on cancelled / no-show bookings', async () => {
      scenario.booking = { ...booking, status: BookingStatus.NO_SHOW };
      await expect(
        service.addPayment('booking-1', {
          amount: 1000,
          paymentMethod: 'CASH',
        }),
      ).rejects.toThrow('Cannot record a payment on a NO_SHOW booking');
    });

    it('records the payment and refreshes the balance in the same transaction', async () => {
      scenario.booking = booking;
      scenario.paidTotal = 0;

      await service.addPayment('booking-1', {
        amount: 400000,
        paymentMethod: 'CARD',
      });

      expect(savedOf('Payment')[0]).toMatchObject({
        amount: 400000,
        method: PaymentMethod.CREDIT_CARD,
        bookingId: 'booking-1',
      });
      expect(manager.update).toHaveBeenCalledWith(
        Booking,
        { id: 'booking-1' },
        expect.objectContaining({ remainingAmount: 1000000 }),
      );
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('addServiceUsage', () => {
    it('keeps the extras of a room-less booking out of its agreed room amount', async () => {
      // agreed room 1,000,000 + 100k services + 250k rental already in the stored total
      scenario.booking = {
        id: 'booking-1',
        propertyId: 'property-1',
        status: BookingStatus.CONFIRMED,
        checkIn: vn('2026-11-01T14:00:00'),
        checkOut: vn('2026-11-03T12:00:00'),
        totalAmount: 1350000,
      };
      scenario.bookingRooms = [];
      scenario.serviceTotal = 100000;
      scenario.extras = { VehicleRental: 250000 };
      manager.findOne.mockResolvedValueOnce({
        id: 'service-1',
        price: 50000,
      } as never);

      await service.addServiceUsage('booking-1', {
        serviceId: 'service-1',
        quantity: 1,
      });

      expect(manager.update).toHaveBeenCalledWith(
        Booking,
        { id: 'booking-1' },
        expect.objectContaining({ totalAmount: 1350000 }),
      );
    });
  });

  describe('findOne', () => {
    it('exposes the bill breakdown (room + services + extras = totalAmount)', async () => {
      bookingRepo.findOne.mockResolvedValueOnce({
        id: 'booking-1',
        bookingCode: 'BK-TEST',
        totalAmount: 1430000,
        paidAmount: 300000,
        rooms: [],
        serviceUsages: [{ id: 'su-1', amount: 100000 }],
      } as never);
      scenario.extras = {
        MinibarTransaction: 50000,
        LaundryOrder: 80000,
        VehicleRental: 200000,
      };

      const booking = await service.findOne('booking-1');

      expect(booking).toMatchObject({
        roomCharge: 1000000,
        serviceCharges: 100000,
        extraCharges: 330000,
        extraChargeBreakdown: {
          minibar: 50000,
          laundry: 80000,
          rental: 200000,
        },
        remainingAmount: 1130000,
      });
    });
  });

  describe('remove', () => {
    it('only deletes PENDING / CANCELLED bookings', async () => {
      scenario.booking = { id: 'booking-1', status: BookingStatus.CONFIRMED };
      await expect(service.remove('booking-1')).rejects.toThrow(
        'Only PENDING or CANCELLED',
      );
    });

    it('keeps bookings that have payments', async () => {
      scenario.booking = { id: 'booking-1', status: BookingStatus.CANCELLED };
      manager.count.mockResolvedValueOnce(1);
      await expect(service.remove('booking-1')).rejects.toThrow(
        'recorded payments',
      );
      expect(manager.delete).not.toHaveBeenCalled();
    });

    it('deletes children explicitly, then the booking', async () => {
      scenario.booking = { id: 'booking-1', status: BookingStatus.PENDING };
      await service.remove('booking-1');
      expect(
        manager.delete.mock.calls.map(
          ([entity]) => (entity as { name: string }).name,
        ),
      ).toEqual(['ServiceUsage', 'Payment', 'BookingRoom', 'Booking']);
    });
  });

  describe('extra charges', () => {
    const qbOf = (entityName: string) =>
      manager.createQueryBuilder.mock.results.find(
        (_result, i) =>
          manager.createQueryBuilder.mock.calls[i][0].name === entityName,
      )?.value as Record<string, jest.Mock>;

    it('counts minibar consumption, live laundry orders and live rentals only', async () => {
      scenario.extras = {
        MinibarTransaction: 50000,
        LaundryOrder: 80000,
        VehicleRental: 200000,
      };

      await expect(
        getExtraCharges(manager as never, 'booking-1'),
      ).resolves.toEqual({
        minibar: 50000,
        laundry: 80000,
        rental: 200000,
        total: 330000,
      });

      expect(qbOf('MinibarTransaction').where).toHaveBeenCalledWith(
        'br.bookingId = :bookingId',
        { bookingId: 'booking-1' },
      );
      expect(qbOf('MinibarTransaction').andWhere).toHaveBeenCalledWith(
        'mt.type = :consume',
        { consume: MinibarTransactionType.CONSUME },
      );
      expect(qbOf('LaundryOrder').andWhere).toHaveBeenCalledWith(
        'lo.status <> :cancelled',
        { cancelled: LaundryStatus.CANCELLED },
      );
      expect(qbOf('VehicleRental').where).toHaveBeenCalledWith(
        'vr.bookingId = :bookingId',
        { bookingId: 'booking-1' },
      );
      expect(qbOf('VehicleRental').andWhere).toHaveBeenCalledWith(
        'vr.status <> :cancelled',
        { cancelled: RentalStatus.CANCELLED },
      );
      expect(qbOf('VehicleRental').andWhere).toHaveBeenCalledWith(
        'vr.serviceUsageId IS NULL',
      );
    });

    it('derives a room-less booking room amount net of services and extras', async () => {
      scenario.bookingRooms = [];
      scenario.serviceTotal = 100000;
      scenario.extras = { MinibarTransaction: 50000, VehicleRental: 200000 };

      await expect(
        computeRoomCharge(manager as never, {
          id: 'booking-1',
          checkIn: vn('2026-11-01T14:00:00'),
          checkOut: vn('2026-11-03T12:00:00'),
          totalAmount: 1350000,
        }),
      ).resolves.toBe(1000000);
    });

    it('recalculateBookingTotals locks the booking and captures the room charge before the change', async () => {
      scenario.booking = {
        id: 'booking-1',
        status: BookingStatus.CHECKED_IN,
        checkIn: vn('2026-11-01T14:00:00'),
        checkOut: vn('2026-11-03T12:00:00'),
        totalAmount: 1200000, // agreed room 1,000,000 + 200k rental
      };
      scenario.bookingRooms = [];
      scenario.paidTotal = 1200000;
      scenario.extras = { VehicleRental: 200000 };

      const totals = await recalculateBookingTotals(
        manager as never,
        'booking-1',
        () => {
          scenario.extras = {}; // the rental is cancelled
          return Promise.resolve();
        },
      );

      expect(totals).toEqual({
        totalAmount: 1000000,
        paidAmount: 1200000,
        remainingAmount: 0,
      });
      expect(qbOf('Booking').setLock).toHaveBeenCalledWith('pessimistic_write');
    });

    it('addBookingCharge refuses CANCELLED / NO_SHOW bookings but bills CHECKED_OUT ones', async () => {
      const write = jest.fn(() => Promise.resolve('charge'));
      const base = {
        id: 'booking-1',
        checkIn: vn('2026-11-01T14:00:00'),
        checkOut: vn('2026-11-03T12:00:00'),
      };
      scenario.bookingRooms = [
        { id: 'br-1', roomId: 'room-101', priceAtBooking: 500000 },
      ];

      for (const status of [BookingStatus.CANCELLED, BookingStatus.NO_SHOW]) {
        scenario.booking = { ...base, status };
        await expect(
          addBookingCharge(manager as never, { bookingId: 'booking-1' }, write),
        ).rejects.toThrow(`Cannot add charges to a ${status} booking`);
      }
      expect(write).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();

      scenario.booking = null;
      await expect(
        addBookingCharge(manager as never, { bookingId: 'booking-1' }, write),
      ).rejects.toBeInstanceOf(NotFoundException);

      scenario.booking = { ...base, status: BookingStatus.CHECKED_OUT };
      scenario.extras = { MinibarTransaction: 60000 };
      await expect(
        addBookingCharge(manager as never, { bookingId: 'booking-1' }, write),
      ).resolves.toBe('charge');
      // 2 nights × 500k + the 60k late minibar find
      expect(manager.update).toHaveBeenCalledWith(
        Booking,
        { id: 'booking-1' },
        { totalAmount: 1060000, paidAmount: 0, remainingAmount: 1060000 },
      );
    });
  });

  describe('helpers', () => {
    it('allows undoing a check-in but nothing after checkout', () => {
      expect(() =>
        assertStatusTransition(
          BookingStatus.CHECKED_IN,
          BookingStatus.CONFIRMED,
        ),
      ).not.toThrow();
      expect(() =>
        assertStatusTransition(BookingStatus.CONFIRMED, BookingStatus.PENDING),
      ).not.toThrow();
      expect(() =>
        assertStatusTransition(BookingStatus.NO_SHOW, BookingStatus.CONFIRMED),
      ).toThrow();
    });

    it('reads calendar dates in Vietnam time', () => {
      expect(toDateKey('2026-02-30')).toBeUndefined();
      expect(toDateKey('2026-10-31T20:00:00.000Z')).toBe('2026-11-01');
      expect(vnDateAtTime('2026-11-01', '14:00', '12:00').toISOString()).toBe(
        '2026-11-01T07:00:00.000Z',
      );
      expect(vnDateAtTime('2026-11-01', 'bad', '12:00').toISOString()).toBe(
        '2026-11-01T05:00:00.000Z',
      );
    });
  });
});
