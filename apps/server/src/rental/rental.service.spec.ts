import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RentalService } from './rental.service';
import { Vehicle, VehicleStatus } from './entities/vehicle.entity';
import { RentalStatus, VehicleRental } from './entities/vehicle-rental.entity';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';

describe('RentalService', () => {
  let service: RentalService;

  // Booking-totals queries (booking lock + Σ services / extras / payments)
  let booking: Partial<Booking> | null = null;
  let sums: Record<string, number> = {};
  let bookingRooms: Array<{ id: string; priceAtBooking: number }> = [];
  const totalsQueries: Array<Record<string, jest.Mock>> = [];
  const totalsQb = (entity: { name: string }) => {
    const qb: Record<string, jest.Mock> = {};
    for (const method of ['select', 'where', 'andWhere', 'innerJoin', 'setLock']) {
      qb[method] = jest.fn(() => qb);
    }
    qb.getOne = jest.fn(async () => booking);
    qb.getRawOne = jest.fn(async () => ({ total: sums[entity.name] ?? 0 }));
    totalsQueries.push(qb);
    return qb;
  };

  const manager = {
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    find: jest.fn(async () => bookingRooms),
    createQueryBuilder: jest.fn(totalsQb),
    update: jest.fn(),
    create: jest.fn((_entity: unknown, value: unknown) => value),
    save: jest.fn(async (value: unknown) => value),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) => work(manager)),
  };
  const rentalRepo = { findOneBy: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    manager.update.mockReset();
    booking = null;
    sums = {};
    bookingRooms = [];
    totalsQueries.length = 0;
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RentalService,
        { provide: getRepositoryToken(Vehicle), useValue: {} },
        { provide: getRepositoryToken(VehicleRental), useValue: rentalRepo },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<RentalService>(RentalService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('only rents a vehicle that belongs to the rental property', async () => {
    manager.findOne.mockResolvedValue(null);

    await expect(
      service.createRental({
        vehicleId: 'vehicle-of-other-property',
        propertyId: 'prop-1',
        startTime: '2026-10-01T08:00:00.000Z',
        endTime: '2026-10-02T08:00:00.000Z',
        pricePerDay: 150000,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(manager.findOne).toHaveBeenCalledWith(
      Vehicle,
      expect.objectContaining({
        where: { id: 'vehicle-of-other-property', propertyId: 'prop-1' },
      }),
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('recordReturn scopes by property and reads the result inside the transaction', async () => {
    manager.findOne.mockResolvedValue({
      id: 'rental-1',
      status: RentalStatus.ACTIVE,
      vehicleId: 'vehicle-1',
    });
    const returned = { id: 'rental-1', status: RentalStatus.COMPLETED };
    manager.findOneBy.mockResolvedValue(returned);

    await expect(service.recordReturn('rental-1', 'prop-1')).resolves.toBe(returned);

    expect(manager.findOne).toHaveBeenCalledWith(
      VehicleRental,
      expect.objectContaining({ where: { id: 'rental-1', propertyId: 'prop-1' } }),
    );
    expect(manager.update).toHaveBeenCalledWith(
      Vehicle,
      { id: 'vehicle-1', status: VehicleStatus.RENTED },
      { status: VehicleStatus.AVAILABLE },
    );
    expect(manager.findOneBy).toHaveBeenCalledWith(VehicleRental, { id: 'rental-1' });
    expect(rentalRepo.findOneBy).not.toHaveBeenCalled();
  });

  describe('booking bill', () => {
    const stay = {
      id: 'booking-1',
      checkIn: new Date('2026-11-01T07:00:00.000Z'),
      checkOut: new Date('2026-11-03T05:00:00.000Z'),
    };
    const dto = {
      propertyId: 'prop-1',
      bookingId: 'booking-1',
      vehicleName: 'Honda Vision',
      startTime: '2026-11-01T08:00:00.000Z',
      endTime: '2026-11-03T08:00:00.000Z',
      pricePerDay: 150000,
    };
    const bookingUpdates = () =>
      manager.update.mock.calls.filter(([entity]) => entity === Booking);

    it('bills a rental on its booking (same property) in the same transaction', async () => {
      booking = { ...stay, status: BookingStatus.CHECKED_IN };
      bookingRooms = [{ id: 'br-1', priceAtBooking: 500000 }];
      sums = { VehicleRental: 300000 };

      const rental: any = await service.createRental(dto);

      expect(rental).toMatchObject({ bookingId: 'booking-1', totalAmount: 300000 });
      const lock = totalsQueries[0];
      expect(lock.setLock).toHaveBeenCalledWith('pessimistic_write');
      expect(lock.andWhere).toHaveBeenCalledWith('booking.propertyId = :propertyId', {
        propertyId: 'prop-1',
      });
      // 2 nights × 500k + 2 days × 150k
      expect(bookingUpdates()).toEqual([
        [
          Booking,
          { id: 'booking-1' },
          { totalAmount: 1300000, paidAmount: 0, remainingAmount: 1300000 },
        ],
      ]);
    });

    it('refuses to link a rental to a NO_SHOW booking or one of another property', async () => {
      booking = { ...stay, status: BookingStatus.NO_SHOW };
      await expect(service.createRental(dto)).rejects.toThrow(
        'Cannot add charges to a NO_SHOW booking',
      );

      booking = null;
      await expect(service.createRental(dto)).rejects.toBeInstanceOf(NotFoundException);
      expect(manager.save).not.toHaveBeenCalled();
      expect(bookingUpdates()).toHaveLength(0);
    });

    it('takes a cancelled rental off the bill and keeps a room-less booking room amount', async () => {
      manager.findOne.mockResolvedValue({
        id: 'rental-1',
        status: RentalStatus.ACTIVE,
        bookingId: 'booking-1',
      });
      // room-less booking: agreed room 1,000,000 + 300k rental
      booking = { ...stay, status: BookingStatus.CONFIRMED, totalAmount: 1300000 };
      sums = { VehicleRental: 300000 };
      manager.update.mockImplementation(async (entity: unknown, _id: unknown, patch: any) => {
        if (entity === VehicleRental && patch.status === RentalStatus.CANCELLED) {
          sums = {};
        }
      });

      await service.updateStatus('rental-1', RentalStatus.CANCELLED, 'prop-1');

      expect(bookingUpdates()).toEqual([
        [
          Booking,
          { id: 'booking-1' },
          { totalAmount: 1000000, paidAmount: 0, remainingAmount: 1000000 },
        ],
      ]);
    });

    it('re-derives the booking totals on return', async () => {
      manager.findOne.mockResolvedValue({
        id: 'rental-1',
        status: RentalStatus.ACTIVE,
        bookingId: 'booking-1',
      });
      booking = { ...stay, status: BookingStatus.CHECKED_IN };
      bookingRooms = [{ id: 'br-1', priceAtBooking: 500000 }];
      sums = { VehicleRental: 300000, Payment: 1000000 };

      await service.recordReturn('rental-1', 'prop-1');

      expect(manager.update).toHaveBeenCalledWith(
        VehicleRental,
        'rental-1',
        expect.objectContaining({ status: RentalStatus.COMPLETED }),
      );
      expect(bookingUpdates()).toEqual([
        [
          Booking,
          { id: 'booking-1' },
          { totalAmount: 1300000, paidAmount: 1000000, remainingAmount: 300000 },
        ],
      ]);
    });
  });
});
