import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In } from 'typeorm';
import { Booking, BookingStatus } from './entities/booking.entity';
import { BookingRoom } from './entities/booking-room.entity';
import {
  Payment,
  PaymentMethod,
  PaymentStatus,
} from './entities/payment.entity';
import { Service } from './entities/service.entity';
import { ServiceUsage } from './entities/service-usage.entity';
import { Guest } from '../guest/entities/guest.entity';
import { Room } from '../room/entities/room.entity';
import {
  MinibarTransaction,
  MinibarTransactionType,
} from '../minibar/entities/minibar-transaction.entity';
import {
  countNights,
  parseRangeEnd,
  parseRangeStart,
} from '../common/utils/date.util';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingDto } from './dto/update-booking.dto';
import {
  CreatePaymentDto,
  PAYMENT_METHOD_ALIASES,
} from './dto/create-payment.dto';
import {
  CreateServiceUsageDto,
  UpdateServiceUsageDto,
} from './dto/create-service-usage.dto';
import { CreateServiceDto, UpdateServiceDto } from './dto/service.dto';
import {
  applyBookingCancellation,
  applyBookingTotals,
  assertStatusTransition,
  assertStayRange,
  computeRoomCharge,
  ExtraCharges,
  getExtraCharges,
  parseInstant,
  refreshBookingBalance,
  round2,
  sumCompletedPayments,
  TERMINAL_BOOKING_STATUSES,
  withBookingCode,
} from './booking-helpers';
import {
  assertRoomsAvailable,
  lockPropertyRooms,
  NON_BLOCKING_BOOKING_STATUSES,
  occupyRooms,
  releaseRooms,
  vacateRooms,
} from './room-availability';

/** Hard cap for date-range listings (calendar) — they return every overlapping booking. */
const RANGE_LIST_CAP = 2000;

export interface NewBookingInput {
  bookingCode: string;
  propertyId: string;
  guestId: string;
  checkIn: Date;
  checkOut: Date;
  status?: BookingStatus;
  source?: string;
  notes?: string;
  adults?: number;
  children?: number;
  infants?: number;
  rooms: Array<{ roomId: string; priceAtBooking: number }>;
}

@Injectable()
export class BookingService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(BookingRoom)
    private readonly bookingRoomRepo: Repository<BookingRoom>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    @InjectRepository(Service)
    private readonly serviceRepo: Repository<Service>,
    @InjectRepository(ServiceUsage)
    private readonly serviceUsageRepo: Repository<ServiceUsage>,
    @InjectRepository(MinibarTransaction)
    private readonly minibarTxRepo: Repository<MinibarTransaction>,
    private dataSource: DataSource,
  ) {}

  /**
   * `extras` (detail view only) adds the bill breakdown. The server keeps
   * totalAmount = roomCharge + serviceCharges + extraCharges, so the room line is what the
   * services and extras don't cover and the lines always add up to totalAmount.
   */
  private normalizeBooking(booking: Booking, extras?: ExtraCharges) {
    const normalizedRooms = (booking.rooms || []).map((room) => ({
      ...room,
      price: room.priceAtBooking,
      roomType: room.room?.roomType,
    }));

    const normalizedPayments = (booking.payments || []).map((payment) => ({
      ...payment,
      paidAt: payment.createdAt,
      note: payment.notes,
    }));

    const normalizedUsages = (booking.serviceUsages || []).map((usage) => ({
      ...usage,
      notes: usage.note,
      createdAt: usage.createdAt,
    }));

    const paidAmount = Number(
      booking.paidAmount ??
        normalizedPayments.reduce(
          (sum, payment) => sum + Number(payment.amount || 0),
          0,
        ),
    );
    const remainingAmount = Math.max(
      0,
      Number(booking.totalAmount || 0) - paidAmount,
    );
    const paymentStatus =
      remainingAmount <= 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

    let charges = {};
    if (extras) {
      const serviceCharges = round2(
        normalizedUsages.reduce(
          (sum, usage) => sum + Number(usage.amount || 0),
          0,
        ),
      );
      charges = {
        roomCharge: Math.max(
          0,
          round2(
            Number(booking.totalAmount || 0) - serviceCharges - extras.total,
          ),
        ),
        serviceCharges,
        extraCharges: extras.total,
        extraChargeBreakdown: {
          minibar: extras.minibar,
          laundry: extras.laundry,
          rental: extras.rental,
        },
      };
    }

    return {
      ...booking,
      code: booking.bookingCode,
      rooms: normalizedRooms,
      bookingRooms: normalizedRooms,
      paidAmount,
      remainingAmount,
      paymentStatus,
      payments: normalizedPayments,
      serviceUsages: normalizedUsages,
      ...charges,
    };
  }

  /** Loads the booking with a row lock (FOR UPDATE), scoped to the property when given. */
  private async lockBooking(
    manager: EntityManager,
    id: string,
    propertyId?: string,
  ): Promise<Booking> {
    const qb = manager
      .createQueryBuilder(Booking, 'booking')
      .setLock('pessimistic_write')
      .where('booking.id = :id', { id });
    if (propertyId)
      qb.andWhere('booking.propertyId = :propertyId', { propertyId });
    const booking = await qb.getOne();
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  private async assertBookingInScope(
    bookingId: string,
    propertyId?: string,
  ): Promise<void> {
    const exists = await this.bookingRepo.exists({
      where: { id: bookingId, ...(propertyId ? { propertyId } : {}) },
    });
    if (!exists) throw new NotFoundException('Booking not found');
  }

  private async assertGuestInProperty(
    manager: EntityManager,
    guestId: string,
    propertyId: string,
  ): Promise<void> {
    const exists = await manager.exists(Guest, {
      where: { id: guestId, propertyId },
    });
    if (!exists)
      throw new BadRequestException('Guest not found in this property');
  }

  /**
   * Inserts a booking and its rooms inside the caller's transaction: validates the stay, checks
   * the guest and rooms belong to the property, locks the rooms and rejects overlaps.
   * Used by POST /bookings and the public website.
   */
  async insertBooking(
    manager: EntityManager,
    input: NewBookingInput,
  ): Promise<Booking> {
    assertStayRange(input.checkIn, input.checkOut);

    const roomIds = input.rooms.map((room) => room.roomId);
    if (new Set(roomIds).size !== roomIds.length) {
      throw new BadRequestException('The same room is listed more than once');
    }
    const status = input.status ?? BookingStatus.CONFIRMED;
    if (status === BookingStatus.CHECKED_IN && roomIds.length === 0) {
      throw new BadRequestException('A room must be assigned to check in');
    }

    await this.assertGuestInProperty(manager, input.guestId, input.propertyId);

    if (roomIds.length > 0) {
      const locked = await lockPropertyRooms(manager, input.propertyId, {
        roomIds,
      });
      if (locked.length !== roomIds.length) {
        throw new BadRequestException(
          'One or more rooms do not belong to this property',
        );
      }
      await assertRoomsAvailable(
        manager,
        roomIds,
        input.checkIn,
        input.checkOut,
      );
    }

    const nights = countNights(input.checkIn, input.checkOut);
    const totalAmount = round2(
      input.rooms.reduce(
        (sum, room) => sum + Number(room.priceAtBooking || 0),
        0,
      ) * nights,
    );

    const booking = await manager.save(
      manager.create(Booking, {
        bookingCode: input.bookingCode,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        status,
        source: input.source,
        notes: input.notes,
        adults: input.adults ?? 1,
        children: input.children ?? 0,
        infants: input.infants ?? 0,
        guestId: input.guestId,
        propertyId: input.propertyId,
        totalAmount,
        paidAmount: 0,
        remainingAmount: totalAmount,
        actualCheckIn:
          status === BookingStatus.CHECKED_IN ? new Date() : undefined,
      }),
    );

    if (roomIds.length > 0) {
      await manager.save(
        input.rooms.map((room) =>
          manager.create(BookingRoom, {
            bookingId: booking.id,
            roomId: room.roomId,
            priceAtBooking: room.priceAtBooking,
          }),
        ),
      );
    }

    if (status === BookingStatus.CHECKED_IN) {
      await occupyRooms(manager, input.propertyId, roomIds, {
        bookingId: booking.id,
      });
    }

    return booking;
  }

  async create(dto: CreateBookingDto): Promise<Booking> {
    const checkIn = parseInstant(dto.checkIn, 'checkIn');
    const checkOut = parseInstant(dto.checkOut, 'checkOut');
    assertStayRange(checkIn, checkOut);

    const booking = await withBookingCode(
      (bookingCode) =>
        this.dataSource.transaction((manager) =>
          this.insertBooking(manager, {
            bookingCode,
            propertyId: dto.propertyId,
            guestId: dto.guestId,
            checkIn,
            checkOut,
            status: dto.status,
            source: dto.source,
            notes: dto.notes,
            adults: dto.adults,
            children: dto.children,
            infants: dto.infants,
            rooms: dto.rooms ?? [],
          }),
        ),
      dto.bookingCode,
    );
    return this.findOne(booking.id);
  }

  async findAll(params?: {
    propertyId?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }): Promise<Booking[]> {
    const qb = this.bookingRepo
      .createQueryBuilder('booking')
      .leftJoinAndSelect('booking.guest', 'guest')
      .leftJoinAndSelect('booking.rooms', 'rooms')
      .leftJoinAndSelect('rooms.room', 'room')
      .leftJoinAndSelect('room.roomType', 'roomType')
      .leftJoinAndSelect('booking.payments', 'payments')
      .leftJoinAndSelect('booking.serviceUsages', 'serviceUsages')
      .orderBy('booking.createdAt', 'DESC');

    if (params?.propertyId) {
      qb.andWhere('booking.propertyId = :propertyId', {
        propertyId: params.propertyId,
      });
    }

    const rangeStart = parseRangeStart(params?.startDate);
    const rangeEnd = parseRangeEnd(params?.endDate);
    if (params?.startDate && !rangeStart)
      throw new BadRequestException('startDate is not a valid date');
    if (params?.endDate && !rangeEnd)
      throw new BadRequestException('endDate is not a valid date');
    if (rangeStart && rangeEnd && rangeEnd < rangeStart) {
      throw new BadRequestException('endDate must not be before startDate');
    }

    if (rangeStart || rangeEnd) {
      // Every stay that overlaps the window (the calendar relies on this), no `limit`.
      if (rangeStart)
        qb.andWhere('booking.checkOut > :rangeStart', { rangeStart });
      if (rangeEnd) qb.andWhere('booking.checkIn <= :rangeEnd', { rangeEnd });
      qb.take(RANGE_LIST_CAP);
    } else if (
      params?.limit &&
      Number.isFinite(params.limit) &&
      params.limit > 0
    ) {
      qb.take(Math.min(Math.trunc(params.limit), RANGE_LIST_CAP));
    }

    const bookings = await qb.getMany();

    return bookings.map((booking) => this.normalizeBooking(booking) as Booking);
  }

  async findOne(id: string, propertyId?: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({
      where: { id, ...(propertyId ? { propertyId } : {}) },
      relations: [
        'guest',
        'rooms',
        'rooms.room',
        'rooms.room.roomType',
        'payments',
        'serviceUsages',
        'serviceUsages.service',
      ],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    const extras = await getExtraCharges(this.dataSource.manager, booking.id);
    return this.normalizeBooking(booking, extras);
  }

  async update(
    id: string,
    dto: UpdateBookingDto,
    propertyId?: string,
  ): Promise<Booking> {
    await this.dataSource.transaction(async (manager) => {
      const booking = await this.lockBooking(manager, id, propertyId);
      const rooms = await manager.find(BookingRoom, {
        where: { bookingId: booking.id },
        order: { createdAt: 'ASC' },
      });
      const previousRoomIds = rooms.map((room) => room.roomId);

      const fromStatus = booking.status;
      const toStatus = dto.status ?? fromStatus;
      const statusChanging = toStatus !== fromStatus;
      if (statusChanging) assertStatusTransition(fromStatus, toStatus);

      const oldCheckIn = booking.checkIn;
      const oldCheckOut = booking.checkOut;
      const checkIn = dto.checkIn
        ? parseInstant(dto.checkIn, 'checkIn')
        : oldCheckIn;
      const checkOut = dto.checkOut
        ? parseInstant(dto.checkOut, 'checkOut')
        : oldCheckOut;
      const datesChanged =
        checkIn.getTime() !== oldCheckIn.getTime() ||
        checkOut.getTime() !== oldCheckOut.getTime();
      const guestChanging =
        dto.guestId !== undefined && dto.guestId !== booking.guestId;

      if (dto.bookingRoomId && !dto.roomId) {
        throw new BadRequestException(
          'roomId is required when bookingRoomId is given',
        );
      }

      // Room (re)assignment target
      let reassigned: BookingRoom | undefined;
      let newRoomId: string | undefined;
      if (dto.addRoom && (!dto.roomId || dto.bookingRoomId)) {
        throw new BadRequestException(
          'addRoom needs roomId and cannot be combined with bookingRoomId',
        );
      }
      if (dto.roomId) {
        if (dto.addRoom) {
          // Add the room alongside the existing ones (no reassignment)
        } else if (dto.bookingRoomId) {
          reassigned = rooms.find((room) => room.id === dto.bookingRoomId);
          if (!reassigned)
            throw new BadRequestException(
              'bookingRoomId does not belong to this booking',
            );
        } else if (rooms.length === 1) {
          reassigned = rooms[0];
        } else if (rooms.length > 1) {
          throw new BadRequestException(
            'This booking has several rooms; pass bookingRoomId to choose which one to reassign',
          );
        }
        if (!reassigned || reassigned.roomId !== dto.roomId) {
          if (rooms.some((room) => room.roomId === dto.roomId)) {
            throw new BadRequestException(
              'This room is already assigned to the booking',
            );
          }
          newRoomId = dto.roomId;
        }
      }

      // Terminal bookings keep their stay; the only exception is the checkout itself.
      const lockedStay = TERMINAL_BOOKING_STATUSES.includes(fromStatus);
      if (lockedStay && (datesChanged || newRoomId || guestChanging)) {
        throw new BadRequestException(
          `Cannot change the dates, rooms or guest of a ${fromStatus} booking`,
        );
      }

      if (datesChanged) assertStayRange(checkIn, checkOut);

      if (guestChanging) {
        await this.assertGuestInProperty(
          manager,
          dto.guestId!,
          booking.propertyId,
        );
        booking.guestId = dto.guestId!;
      }

      if (datesChanged || newRoomId) {
        const keptRoomIds = rooms
          .filter((room) => room !== reassigned || !newRoomId)
          .map((room) => room.roomId);
        // One ordered lock over every room involved (incl. a room being left) avoids deadlocks
        // with the room-status updates below.
        const lockIds = newRoomId
          ? [...previousRoomIds, newRoomId]
          : previousRoomIds;
        const locked = await lockPropertyRooms(manager, booking.propertyId, {
          roomIds: lockIds,
        });
        if (newRoomId && !locked.some((room) => room.id === newRoomId)) {
          throw new BadRequestException('Room not found in this property');
        }

        // A checkout records a stay that already happened: never refuse it over availability.
        const checkingOut =
          statusChanging && toStatus === BookingStatus.CHECKED_OUT;
        const shrinkOnly =
          checkIn.getTime() >= oldCheckIn.getTime() &&
          checkOut.getTime() <= oldCheckOut.getTime();
        if (datesChanged && !shrinkOnly && !checkingOut) {
          // The rooms already hold the old stay: only the added nights need checking (after a
          // mid-stay move the past nights may overlap the previous occupant's stay).
          const added: Array<[Date, Date]> = [];
          if (checkIn < oldCheckIn)
            added.push([
              checkIn,
              checkOut < oldCheckIn ? checkOut : oldCheckIn,
            ]);
          if (checkOut > oldCheckOut)
            added.push([
              checkIn > oldCheckOut ? checkIn : oldCheckOut,
              checkOut,
            ]);
          for (const [from, to] of added) {
            await assertRoomsAvailable(
              manager,
              keptRoomIds,
              from,
              to,
              booking.id,
            );
          }
        }
        if (newRoomId) {
          // An in-house guest only needs the new room from now on, not for the nights already spent.
          const now = new Date();
          const from =
            fromStatus === BookingStatus.CHECKED_IN && now > checkIn
              ? now
              : checkIn;
          await assertRoomsAvailable(
            manager,
            [newRoomId],
            from,
            checkOut,
            booking.id,
          );
        }
      }

      booking.checkIn = checkIn;
      booking.checkOut = checkOut;

      let roomCount = rooms.length;
      if (newRoomId) {
        if (reassigned) {
          reassigned.roomId = newRoomId;
          await manager.save(BookingRoom, reassigned);
        } else {
          const room = await manager.findOne(Room, {
            where: { id: newRoomId },
            relations: ['roomType'],
          });
          const priceAtBooking = await this.priceForAddedRoom(
            manager,
            booking,
            rooms.length,
            room,
          );
          await manager.save(
            manager.create(BookingRoom, {
              bookingId: booking.id,
              roomId: newRoomId,
              priceAtBooking,
            }),
          );
          roomCount++;
        }
      }

      if (statusChanging) {
        switch (toStatus) {
          case BookingStatus.CHECKED_IN:
            if (roomCount === 0)
              throw new BadRequestException('Assign a room before checking in');
            booking.actualCheckIn = new Date();
            break;
          case BookingStatus.CHECKED_OUT:
            booking.actualCheckOut = new Date();
            break;
          case BookingStatus.CANCELLED:
            applyBookingCancellation(booking);
            break;
          default:
            if (fromStatus === BookingStatus.CHECKED_IN)
              booking.actualCheckIn = null as unknown as Date;
        }
        booking.status = toStatus;
      }

      // `reassigned` was updated in place; a first room of a room-less booking is appended.
      const currentRoomIds = rooms.map((room) => room.roomId);
      if (newRoomId && !reassigned) currentRoomIds.push(newRoomId);
      await this.syncRoomStatuses(
        manager,
        booking,
        fromStatus,
        previousRoomIds,
        currentRoomIds,
      );

      if (dto.adults !== undefined) booking.adults = dto.adults;
      if (dto.children !== undefined) booking.children = dto.children;
      if (dto.infants !== undefined) booking.infants = dto.infants;
      if (dto.notes !== undefined) booking.notes = dto.notes;
      if (dto.source !== undefined) booking.source = dto.source;

      await manager.save(Booking, booking);

      if (datesChanged || newRoomId) {
        await applyBookingTotals(
          manager,
          booking.id,
          await computeRoomCharge(manager, booking),
        );
      }
    });

    return this.findOne(id, propertyId);
  }

  /**
   * Nightly price of a room added to a booking:
   *  - it fills a room that was sold but not placed (same room type first) at the sold price,
   *  - the first room of a legacy room-less booking keeps the agreed room amount,
   *  - otherwise the room type's base price (pro-rated to the remaining nights for an in-house
   *    stay, since room prices are nightly over the whole stay).
   * Updates booking.unassignedRooms in memory (saved with the booking).
   */
  private async priceForAddedRoom(
    manager: EntityManager,
    booking: Booking,
    assignedCount: number,
    room: Room | null,
  ): Promise<number> {
    const pending = [...(booking.unassignedRooms ?? [])];
    if (pending.length > 0) {
      const index = Math.max(
        0,
        pending.findIndex((entry) => entry.roomTypeId === room?.roomTypeId),
      );
      const [filled] = pending.splice(index, 1);
      booking.unassignedRooms = pending;
      return round2(Number(filled.nightly || 0));
    }
    if (assignedCount === 0) {
      const agreedRoomCharge = await computeRoomCharge(manager, booking);
      if (agreedRoomCharge > 0)
        return round2(
          agreedRoomCharge / countNights(booking.checkIn, booking.checkOut),
        );
    }
    const basePrice = Number(room?.roomType?.basePrice || 0);
    // A room added to an in-house stay is only used from today: bill the remaining nights.
    const now = new Date();
    if (booking.status === BookingStatus.CHECKED_IN && now > booking.checkIn) {
      const nights = countNights(booking.checkIn, booking.checkOut);
      const remaining = Math.min(nights, countNights(now, booking.checkOut));
      return round2((basePrice * remaining) / nights);
    }
    return basePrice;
  }

  /**
   * Keeps physical room statuses in step with the stay:
   *  - check-in → the rooms become OCCUPIED,
   *  - a checked-in guest moved to another room → new room OCCUPIED, old room CLEANING + task,
   *  - checkout → the rooms become CLEANING with a housekeeping task each,
   *  - check-in undone (back to CONFIRMED) → the rooms go back to AVAILABLE.
   * `booking.status` must already hold the new status.
   */
  private async syncRoomStatuses(
    manager: EntityManager,
    booking: Booking,
    fromStatus: BookingStatus,
    previousRoomIds: string[],
    currentRoomIds: string[],
  ): Promise<void> {
    const wasIn = fromStatus === BookingStatus.CHECKED_IN;
    const isIn = booking.status === BookingStatus.CHECKED_IN;
    if (!wasIn && !isIn) return;

    if (isIn) {
      const entering = wasIn
        ? currentRoomIds.filter((roomId) => !previousRoomIds.includes(roomId))
        : currentRoomIds;
      await occupyRooms(manager, booking.propertyId, entering, {
        bookingId: booking.id,
        move: wasIn,
      });
    }
    if (!wasIn) return;

    if (isIn) {
      const left = previousRoomIds.filter(
        (roomId) => !currentRoomIds.includes(roomId),
      );
      await vacateRooms(manager, booking, left, 'move');
    } else if (booking.status === BookingStatus.CHECKED_OUT) {
      // The guest physically stayed in the rooms held before this update.
      await vacateRooms(manager, booking, previousRoomIds, 'checkout');
    } else {
      await releaseRooms(
        manager,
        booking.propertyId,
        previousRoomIds,
        booking.id,
      );
    }
  }

  async remove(id: string, propertyId?: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const booking = await this.lockBooking(manager, id, propertyId);
      if (
        ![BookingStatus.PENDING, BookingStatus.CANCELLED].includes(
          booking.status,
        )
      ) {
        throw new BadRequestException(
          `Only PENDING or CANCELLED bookings can be deleted (this one is ${booking.status}).`,
        );
      }
      const paid = await manager.count(Payment, {
        where: { bookingId: id, status: PaymentStatus.COMPLETED },
      });
      if (paid > 0) {
        throw new BadRequestException(
          'This booking has recorded payments and cannot be deleted; keep it as CANCELLED instead.',
        );
      }
      await manager.delete(ServiceUsage, { bookingId: id });
      await manager.delete(Payment, { bookingId: id });
      await manager.delete(BookingRoom, { bookingId: id });
      await manager.delete(Booking, { id });
    });
  }

  async addPayment(
    bookingId: string,
    dto: CreatePaymentDto,
    propertyId?: string,
  ): Promise<Payment> {
    return this.dataSource.transaction(async (manager) => {
      const booking = await this.lockBooking(manager, bookingId, propertyId);
      if (NON_BLOCKING_BOOKING_STATUSES.includes(booking.status)) {
        throw new BadRequestException(
          `Cannot record a payment on a ${booking.status} booking`,
        );
      }

      const paid = await sumCompletedPayments(manager, booking.id);
      const remaining = Math.max(
        0,
        round2(Number(booking.totalAmount || 0) - paid),
      );
      const amount = round2(Number(dto.amount));
      if (remaining <= 0)
        throw new BadRequestException('This booking is already fully paid');
      if (amount > remaining) {
        throw new BadRequestException(
          `Payment amount (${amount}) exceeds the remaining balance (${remaining})`,
        );
      }

      const payment = await manager.save(
        manager.create(Payment, {
          amount,
          method:
            PAYMENT_METHOD_ALIASES[
              String(dto.paymentMethod).trim().toUpperCase()
            ] ?? PaymentMethod.OTHER,
          status: PaymentStatus.COMPLETED,
          notes: dto.notes,
          reference: dto.reference,
          bookingId: booking.id,
          propertyId: booking.propertyId,
        }),
      );
      await refreshBookingBalance(manager, booking);
      return payment;
    });
  }

  async addServiceUsage(
    bookingId: string,
    dto: CreateServiceUsageDto,
    propertyId?: string,
  ): Promise<ServiceUsage> {
    return this.dataSource.transaction(async (manager) => {
      const booking = await this.lockBooking(manager, bookingId, propertyId);
      if (NON_BLOCKING_BOOKING_STATUSES.includes(booking.status)) {
        throw new BadRequestException(
          `Cannot add services to a ${booking.status} booking`,
        );
      }

      let service: Service | null;
      if (dto.serviceId) {
        service = await manager.findOne(Service, {
          where: { id: dto.serviceId, propertyId: booking.propertyId },
        });
        if (!service)
          throw new BadRequestException('Service not found in this property');
      } else {
        const name = dto.serviceName!.trim();
        service = await manager.findOne(Service, {
          where: { name, propertyId: booking.propertyId },
        });
        if (!service) {
          service = await manager.save(
            manager.create(Service, {
              name,
              propertyId: booking.propertyId,
              price: dto.priceAtBooking ?? 0,
              isActive: true,
            }),
          );
        }
      }

      const roomCharge = await computeRoomCharge(manager, booking);
      const unitPrice = round2(
        Number(dto.priceAtBooking ?? service.price ?? 0),
      );
      const usage = await manager.save(
        manager.create(ServiceUsage, {
          serviceId: service.id,
          quantity: dto.quantity,
          unitPrice,
          amount: round2(dto.quantity * unitPrice),
          note: dto.notes,
          bookingId: booking.id,
        }),
      );
      await applyBookingTotals(manager, booking.id, roomCharge);
      return usage;
    });
  }

  async findServiceUsages(
    bookingId: string,
    propertyId?: string,
  ): Promise<ServiceUsage[]> {
    await this.assertBookingInScope(bookingId, propertyId);
    return this.serviceUsageRepo.find({
      where: { bookingId },
      relations: ['service'],
      order: { createdAt: 'DESC' },
    });
  }

  /** Locks the usage's booking, then re-reads the usage under that lock. */
  private async lockUsage(
    manager: EntityManager,
    id: string,
    propertyId?: string,
  ): Promise<{ usage: ServiceUsage; booking: Booking }> {
    const found = await manager.findOne(ServiceUsage, {
      where: { id, ...(propertyId ? { booking: { propertyId } } : {}) },
      select: ['id', 'bookingId'],
    });
    if (!found) throw new NotFoundException('Service usage not found');
    const booking = await this.lockBooking(
      manager,
      found.bookingId,
      propertyId,
    );
    const usage = await manager.findOne(ServiceUsage, { where: { id } });
    if (!usage) throw new NotFoundException('Service usage not found');
    return { usage, booking };
  }

  async updateServiceUsage(
    id: string,
    dto: UpdateServiceUsageDto,
    propertyId?: string,
  ): Promise<ServiceUsage> {
    return this.dataSource.transaction(async (manager) => {
      const { usage, booking } = await this.lockUsage(manager, id, propertyId);
      const roomCharge = await computeRoomCharge(manager, booking);

      if (dto.quantity !== undefined) usage.quantity = dto.quantity;
      if (dto.unitPrice !== undefined) usage.unitPrice = round2(dto.unitPrice);
      if (dto.note !== undefined) usage.note = dto.note;
      usage.amount = round2(usage.quantity * Number(usage.unitPrice));

      const updated = await manager.save(ServiceUsage, usage);
      await applyBookingTotals(manager, booking.id, roomCharge);
      return updated;
    });
  }

  async removeServiceUsage(id: string, propertyId?: string) {
    await this.dataSource.transaction(async (manager) => {
      const { usage, booking } = await this.lockUsage(manager, id, propertyId);
      const roomCharge = await computeRoomCharge(manager, booking);
      await manager.delete(ServiceUsage, { id: usage.id });
      await applyBookingTotals(manager, booking.id, roomCharge);
    });
    return { success: true };
  }

  async cancelBooking(
    id: string,
    reason?: string,
    propertyId?: string,
  ): Promise<Booking> {
    await this.dataSource.transaction(async (manager) => {
      const booking = await this.lockBooking(manager, id, propertyId);
      applyBookingCancellation(booking, reason);
      await manager.save(Booking, booking);
    });
    return this.findOne(id, propertyId);
  }

  // Minibar consumption for a booking
  async getMinibarForBooking(bookingId: string, propertyId?: string) {
    await this.assertBookingInScope(bookingId, propertyId);
    const bookingRooms = await this.bookingRoomRepo.find({
      where: { bookingId },
      relations: ['room'],
    });

    if (bookingRooms.length === 0) {
      return { totalAmount: 0, transactions: [], bookingRooms: [] };
    }

    const bookingRoomIds = bookingRooms.map((br) => br.id);

    const transactions = await this.minibarTxRepo.find({
      where: {
        bookingRoomId: In(bookingRoomIds),
        type: MinibarTransactionType.CONSUME,
      },
      relations: ['item', 'staff'],
      order: { createdAt: 'DESC' },
    });

    const enriched = transactions.map((tx) => ({
      ...tx,
      roomNumber:
        bookingRooms.find((br) => br.id === tx.bookingRoomId)?.room
          ?.roomNumber ?? null,
    }));

    const totalAmount = transactions.reduce((sum, t) => sum + t.totalPrice, 0);
    return { totalAmount, transactions: enriched };
  }

  // Service CRUD
  async createService(dto: CreateServiceDto): Promise<Service> {
    const service = this.serviceRepo.create(dto);
    return await this.serviceRepo.save(service);
  }

  async findAllServices(propertyId: string): Promise<Service[]> {
    return await this.serviceRepo.find({
      where: { propertyId },
      order: { group: 'ASC', name: 'ASC' },
    });
  }

  async findOneService(id: string, propertyId?: string): Promise<Service> {
    const service = await this.serviceRepo.findOne({
      where: { id, ...(propertyId ? { propertyId } : {}) },
    });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }

  async updateService(
    id: string,
    dto: UpdateServiceDto,
    propertyId?: string,
  ): Promise<Service> {
    const service = await this.findOneService(id, propertyId);
    Object.assign(service, dto);
    return await this.serviceRepo.save(service);
  }

  async removeService(id: string, propertyId?: string): Promise<void> {
    const service = await this.findOneService(id, propertyId);
    const used = await this.serviceUsageRepo.exists({
      where: { serviceId: service.id },
    });
    if (used) {
      throw new BadRequestException(
        'This service has been used in bookings and cannot be deleted; deactivate it instead.',
      );
    }
    await this.serviceRepo.remove(service);
  }
}
