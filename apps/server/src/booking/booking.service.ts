import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import { randomBytes } from 'crypto';
import { Booking, BookingStatus } from './entities/booking.entity';
import { BookingRoom } from './entities/booking-room.entity';
import { Payment, PaymentMethod } from './entities/payment.entity';
import { Service } from './entities/service.entity';
import { ServiceUsage } from './entities/service-usage.entity';
import { MinibarTransaction, MinibarTransactionType } from '../minibar/entities/minibar-transaction.entity';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingDto } from './dto/update-booking.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { CreateServiceUsageDto } from './dto/create-service-usage.dto';
import { CreateServiceDto, UpdateServiceDto } from './dto/service.dto';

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

  private generateRandomSuffix(): string {
    // 6 chars from alphanumeric set (uppercase) via crypto random bytes
    const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no O/0/I/1 to avoid confusion
    const bytes = randomBytes(6);
    return Array.from(bytes)
      .map((b) => CHARSET[b % CHARSET.length])
      .join('');
  }

  private async generateBookingCode(): Promise<string> {
    // Retry up to 10 times until a unique code is found
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = `BK-${this.generateRandomSuffix()}`;
      const existing = await this.bookingRepo.findOne({
        where: { bookingCode: code },
        select: ['id'],
      });
      if (!existing) return code;
    }
    // Extremely unlikely fallback: timestamp + random suffix
    return `BK-${Date.now().toString(36).toUpperCase().slice(-4)}${this.generateRandomSuffix().slice(0, 2)}`;
  }

  private mapPaymentMethod(method?: string): PaymentMethod {
    if (!method) return PaymentMethod.CASH;

    const normalized = method.toUpperCase().trim();
    const paymentMethodMap: Record<string, PaymentMethod> = {
      CASH: PaymentMethod.CASH,
      TRANSFER: PaymentMethod.TRANSFER,
      CREDIT_CARD: PaymentMethod.CREDIT_CARD,
      CARD: PaymentMethod.CREDIT_CARD,
      MOMO: PaymentMethod.MOMO,
      VN_PAY: PaymentMethod.VN_PAY,
      VNPAY: PaymentMethod.VN_PAY,
    };

    return paymentMethodMap[normalized] || PaymentMethod.OTHER;
  }

  private normalizeBooking(booking: Booking) {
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
    };
  }

  async create(dto: CreateBookingDto): Promise<Booking> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { rooms = [], ...bookingData } = dto;

      const nights = Math.max(
        1,
        Math.ceil(
          (new Date(dto.checkOut).getTime() - new Date(dto.checkIn).getTime()) /
            86_400_000,
        ),
      );
      const totalAmount = rooms.reduce(
        (acc, r) => acc + r.priceAtBooking * nights,
        0,
      );

      const booking = this.bookingRepo.create({
        ...bookingData,
        bookingCode: bookingData.bookingCode || (await this.generateBookingCode()),
        totalAmount,
        remainingAmount: totalAmount,
      });

      const savedBooking = await queryRunner.manager.save(booking);

      const bookingRooms = rooms
        .filter((r) => !!r.roomId)
        .map((r) =>
          this.bookingRoomRepo.create({
            ...r,
            bookingId: savedBooking.id,
          }),
        );

      if (bookingRooms.length > 0) {
        // Check for overlapping bookings to prevent double-booking
        const roomIds = bookingRooms.map((r) => r.roomId);
        const overlapping = await queryRunner.manager
          .createQueryBuilder(BookingRoom, 'br')
          .innerJoin('br.booking', 'b')
          .where('br."roomId" IN (:...roomIds)', { roomIds })
          .andWhere('b.status NOT IN (:...statuses)', {
            statuses: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW],
          })
          .andWhere('b."checkIn" < :checkOut', { checkOut: dto.checkOut })
          .andWhere('b."checkOut" > :checkIn', { checkIn: dto.checkIn })
          .getCount();

        if (overlapping > 0) {
          throw new BadRequestException(
            'One or more selected rooms are already booked for the selected dates.',
          );
        }

        await queryRunner.manager.save(bookingRooms);
      }

      await queryRunner.commitTransaction();
      return this.findOne(savedBooking.id);
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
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

    if (params?.startDate && params?.endDate) {
      qb.andWhere(
        'booking.checkIn <= :endDate AND booking.checkOut >= :startDate',
        {
          startDate: params.startDate,
          endDate: params.endDate,
        },
      );
    } else if (params?.startDate) {
      qb.andWhere('booking.checkOut >= :startDate', {
        startDate: params.startDate,
      });
    } else if (params?.endDate) {
      qb.andWhere('booking.checkIn <= :endDate', { endDate: params.endDate });
    }

    if (params?.limit && Number.isFinite(params.limit) && params.limit > 0) {
      qb.take(params.limit);
    }

    const bookings = await qb.getMany();

    return bookings.map((booking) => this.normalizeBooking(booking) as Booking);
  }

  async findOne(id: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({
      where: { id },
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
    return this.normalizeBooking(booking) as Booking;
  }

  async update(id: string, dto: UpdateBookingDto): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({ where: { id } });
    if (!booking) throw new NotFoundException('Booking not found');
    Object.assign(booking, dto);
    await this.bookingRepo.save(booking);
    return this.findOne(id);
  }

  async remove(id: string): Promise<void> {
    const booking = await this.findOne(id);
    await this.bookingRepo.remove(booking);
  }

  async addPayment(bookingId: string, dto: CreatePaymentDto): Promise<Payment> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Lock the booking row to prevent concurrent payment race conditions
      const booking = await queryRunner.manager
        .createQueryBuilder(Booking, 'booking')
        .setLock('pessimistic_write')
        .where('booking.id = :id', { id: bookingId })
        .getOne();

      if (!booking) throw new NotFoundException('Booking not found');

      const payment = this.paymentRepo.create({
        amount: dto.amount,
        method: this.mapPaymentMethod(dto.paymentMethod),
        notes: dto.notes,
        reference: dto.reference,
        bookingId: booking.id,
        propertyId: booking.propertyId,
      });
      const savedPayment = await queryRunner.manager.save(payment);

      // Atomic update to prevent race conditions
      await queryRunner.manager
        .createQueryBuilder()
        .update(Booking)
        .set({
          paidAmount: () => `COALESCE("paidAmount", 0) + ${Number(dto.amount || 0)}`,
        })
        .where('id = :id', { id: bookingId })
        .execute();

      // Recalculate remainingAmount from the updated paidAmount
      await queryRunner.manager
        .createQueryBuilder()
        .update(Booking)
        .set({
          remainingAmount: () => `GREATEST(0, COALESCE("totalAmount", 0) - COALESCE("paidAmount", 0))`,
        })
        .where('id = :id', { id: bookingId })
        .execute();

      await queryRunner.commitTransaction();
      return savedPayment;
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async addServiceUsage(
    bookingId: string,
    dto: CreateServiceUsageDto,
  ): Promise<ServiceUsage> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Lock the booking row to prevent concurrent race conditions
      const booking = await queryRunner.manager
        .createQueryBuilder(Booking, 'booking')
        .setLock('pessimistic_write')
        .where('booking.id = :id', { id: bookingId })
        .getOne();

      if (!booking) throw new NotFoundException('Booking not found');

      let service = await queryRunner.manager.findOne(Service, {
        where: { name: dto.serviceName, propertyId: booking.propertyId },
      });

      if (!service) {
        service = await queryRunner.manager.save(
          queryRunner.manager.create(Service, {
            name: dto.serviceName,
            propertyId: booking.propertyId,
            price: dto.priceAtBooking,
            isActive: true,
          }),
        );
      }

      const amount = dto.quantity * dto.priceAtBooking;
      const serviceUsage = queryRunner.manager.create(ServiceUsage, {
        serviceId: service.id,
        quantity: dto.quantity,
        unitPrice: dto.priceAtBooking,
        amount,
        note: dto.notes,
        bookingId: booking.id,
      });
      const savedUsage = await queryRunner.manager.save(serviceUsage);

      // Atomic update of totalAmount and remainingAmount
      await queryRunner.manager
        .createQueryBuilder()
        .update(Booking)
        .set({
          totalAmount: () => `COALESCE("totalAmount", 0) + ${Number(amount || 0)}`,
        })
        .where('id = :id', { id: bookingId })
        .execute();

      await queryRunner.manager
        .createQueryBuilder()
        .update(Booking)
        .set({
          remainingAmount: () => `GREATEST(0, COALESCE("totalAmount", 0) - COALESCE("paidAmount", 0))`,
        })
        .where('id = :id', { id: bookingId })
        .execute();

      await queryRunner.commitTransaction();
      return savedUsage;
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async findServiceUsages(bookingId: string): Promise<ServiceUsage[]> {
    return this.serviceUsageRepo.find({
      where: { bookingId },
      relations: ['service'],
      order: { createdAt: 'DESC' },
    });
  }

  async updateServiceUsage(
    id: string,
    dto: { quantity?: number; unitPrice?: number; note?: string },
  ): Promise<ServiceUsage> {
    const usage = await this.serviceUsageRepo.findOne({ where: { id } });
    if (!usage) throw new NotFoundException('Service usage not found');

    const previousAmount = Number(usage.amount || 0);
    if (dto.quantity !== undefined) usage.quantity = dto.quantity;
    if (dto.unitPrice !== undefined) usage.unitPrice = dto.unitPrice;
    if (dto.note !== undefined) usage.note = dto.note;
    usage.amount = usage.quantity * usage.unitPrice;

    const updated = await this.serviceUsageRepo.save(usage);

    // Atomic update: adjust totalAmount by the difference
    const amountDiff = Number(updated.amount || 0) - previousAmount;
    if (amountDiff !== 0) {
      await this.bookingRepo
        .createQueryBuilder()
        .update(Booking)
        .set({
          totalAmount: () => `COALESCE("totalAmount", 0) + ${amountDiff}`,
        })
        .where('id = :id', { id: usage.bookingId })
        .execute();

      await this.bookingRepo
        .createQueryBuilder()
        .update(Booking)
        .set({
          remainingAmount: () => `GREATEST(0, COALESCE("totalAmount", 0) - COALESCE("paidAmount", 0))`,
        })
        .where('id = :id', { id: usage.bookingId })
        .execute();
    }

    return updated;
  }

  async removeServiceUsage(id: string) {
    const usage = await this.serviceUsageRepo.findOne({ where: { id } });
    if (!usage) throw new NotFoundException('Service usage not found');

    await this.serviceUsageRepo.remove(usage);

    // Atomic update: subtract the usage amount from totalAmount
    const usageAmount = Number(usage.amount || 0);
    if (usageAmount !== 0) {
      await this.bookingRepo
        .createQueryBuilder()
        .update(Booking)
        .set({
          totalAmount: () => `GREATEST(0, COALESCE("totalAmount", 0) - ${usageAmount})`,
        })
        .where('id = :id', { id: usage.bookingId })
        .execute();

      await this.bookingRepo
        .createQueryBuilder()
        .update(Booking)
        .set({
          remainingAmount: () => `GREATEST(0, COALESCE("totalAmount", 0) - COALESCE("paidAmount", 0))`,
        })
        .where('id = :id', { id: usage.bookingId })
        .execute();
    }

    return { success: true };
  }

  async cancelBooking(id: string, reason?: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({ where: { id } });
    if (!booking) throw new NotFoundException('Booking not found');

    // Only allow cancellation of PENDING or CONFIRMED bookings
    if (![BookingStatus.PENDING, BookingStatus.CONFIRMED].includes(booking.status as any)) {
      throw new BadRequestException(
        `Cannot cancel a booking with status "${booking.status}". Only PENDING or CONFIRMED bookings can be cancelled.`,
      );
    }

    booking.status = BookingStatus.CANCELLED;
    booking.cancellationReason = reason || '';

    await this.bookingRepo.save(booking);
    return this.findOne(id);
  }

  // Minibar consumption for a booking
  async getMinibarForBooking(bookingId: string) {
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
      roomNumber: bookingRooms.find((br) => br.id === tx.bookingRoomId)?.room?.roomNumber ?? null,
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

  async findOneService(id: string): Promise<Service> {
    const service = await this.serviceRepo.findOne({ where: { id } });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }

  async updateService(id: string, dto: UpdateServiceDto): Promise<Service> {
    const service = await this.findOneService(id);
    Object.assign(service, dto);
    return await this.serviceRepo.save(service);
  }

  async removeService(id: string): Promise<void> {
    const service = await this.findOneService(id);
    await this.serviceRepo.remove(service);
  }
}
