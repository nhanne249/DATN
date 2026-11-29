import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Expense } from './entities/expense.entity';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import { Payment, PaymentStatus } from '../booking/entities/payment.entity';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { UpdateExpenseDto } from './dto/update-expense.dto';

@Injectable()
export class FinanceService {
  constructor(
    @InjectRepository(Expense)
    private expenseRepository: Repository<Expense>,
    @InjectRepository(Payment)
    private paymentRepository: Repository<Payment>,
    @InjectRepository(Booking)
    private bookingRepository: Repository<Booking>,
  ) {}

  async createExpense(createDto: CreateExpenseDto): Promise<Expense> {
    const expense = this.expenseRepository.create(createDto);
    return this.expenseRepository.save(expense);
  }

  async findAllExpenses(propertyId: string): Promise<Expense[]> {
    return this.expenseRepository.find({
      where: { propertyId },
      order: { date: 'DESC' },
    });
  }

  /** `propertyId` scopes the lookup (undefined only for a system admin without a property). */
  async findOneExpense(id: string, propertyId?: string): Promise<Expense> {
    const expense = await this.expenseRepository.findOne({
      where: { id, ...(propertyId ? { propertyId } : {}) },
    });
    if (!expense)
      throw new NotFoundException(`Expense with ID ${id} not found`);
    return expense;
  }

  async updateExpense(
    id: string,
    updateDto: UpdateExpenseDto,
    propertyId?: string,
  ): Promise<Expense> {
    const expense = await this.findOneExpense(id, propertyId);
    // An expense never moves to another property (the body's propertyId is the caller's scope)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { propertyId: _ignored, ...changes } = updateDto;
    if (Object.keys(changes).length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await this.expenseRepository.update(expense.id, changes as any);
    }
    return this.findOneExpense(expense.id, propertyId);
  }

  async removeExpense(id: string, propertyId?: string): Promise<void> {
    const result = await this.expenseRepository.delete({
      id,
      ...(propertyId ? { propertyId } : {}),
    });
    if (result.affected === 0)
      throw new NotFoundException(`Expense with ID ${id} not found`);
  }

  async findAllPayments(propertyId: string): Promise<Payment[]> {
    const payments = await this.paymentRepository.find({
      where: { propertyId },
      relations: [
        'booking',
        'booking.guest',
        'booking.rooms',
        'booking.rooms.room',
      ],
      order: { createdAt: 'DESC' },
    });

    return payments.map((payment) => ({
      ...payment,
      paidAt: payment.createdAt,
      note: payment.notes,
      booking: payment.booking
        ? {
            ...payment.booking,
            code: payment.booking.bookingCode,
            bookingRooms: payment.booking.rooms || [],
          }
        : payment.booking,
    })) as Payment[];
  }

  /**
   * Bookings still owing money: CANCELLED / NO_SHOW are excluded and only COMPLETED
   * payments count as paid. Balances are aggregated in SQL; only owing bookings are loaded.
   */
  async findReceivables(propertyId: string): Promise<any[]> {
    const balances = await this.bookingRepository
      .createQueryBuilder('booking')
      .leftJoin('booking.payments', 'payment', 'payment.status = :completed', {
        completed: PaymentStatus.COMPLETED,
      })
      .select('booking.id', 'id')
      .addSelect('COALESCE(SUM(payment.amount), 0)', 'paid')
      .where('booking.propertyId = :propertyId', { propertyId })
      .andWhere('booking.status NOT IN (:...excluded)', {
        excluded: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW],
      })
      .groupBy('booking.id')
      .having('booking.totalAmount - COALESCE(SUM(payment.amount), 0) > 0')
      .getRawMany<{ id: string; paid: number | string }>();

    if (balances.length === 0) return [];
    const paidById = new Map(
      balances.map((row) => [row.id, Number(row.paid) || 0]),
    );

    const bookings = await this.bookingRepository.find({
      where: { id: In([...paidById.keys()]) },
      relations: ['guest', 'rooms', 'rooms.room'],
      order: { createdAt: 'DESC' },
    });

    return bookings.map((booking) => {
      const paidAmount = paidById.get(booking.id) ?? 0;
      const remainingAmount = Math.max(
        0,
        Number(booking.totalAmount || 0) - paidAmount,
      );
      return {
        ...booking,
        code: booking.bookingCode,
        bookingRooms: booking.rooms || [],
        paidAmount,
        remainingAmount,
        paymentStatus: paidAmount <= 0 ? 'UNPAID' : 'PARTIAL',
        otaCode: null,
        createdBy: null,
      };
    });
  }
}
