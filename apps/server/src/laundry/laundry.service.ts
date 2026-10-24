import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { LaundryOrder, LaundryStatus } from './entities/laundry-order.entity';
import { LaundryOrderItem } from './entities/laundry-order-item.entity';
import {
  CreateLaundryOrderDto,
  UpdateLaundryStatusDto,
} from './dto/laundry.dto';
import { EventsGateway } from '../events/events.gateway';
import { BookingRoom } from '../booking/entities/booking-room.entity';
import {
  addBookingCharge,
  recalculateBookingTotals,
  round2,
} from '../booking/booking-helpers';

// Allowed status transitions (same-status updates only change notes)
const LAUNDRY_TRANSITIONS: Record<LaundryStatus, LaundryStatus[]> = {
  [LaundryStatus.PENDING]: [LaundryStatus.PROCESSING, LaundryStatus.CANCELLED],
  [LaundryStatus.PROCESSING]: [LaundryStatus.DONE, LaundryStatus.CANCELLED],
  [LaundryStatus.DONE]: [LaundryStatus.DELIVERED, LaundryStatus.PROCESSING],
  [LaundryStatus.DELIVERED]: [],
  [LaundryStatus.CANCELLED]: [],
};

const scoped = (id: string, propertyId?: string) =>
  propertyId ? { id, propertyId } : { id };

@Injectable()
export class LaundryService {
  constructor(
    @InjectRepository(LaundryOrder)
    private readonly orderRepo: Repository<LaundryOrder>,
    @InjectRepository(LaundryOrderItem)
    private readonly itemRepo: Repository<LaundryOrderItem>,
    private readonly dataSource: DataSource,
    private readonly eventsGateway: EventsGateway,
  ) {}

  async findAll(propertyId: string, status?: LaundryStatus): Promise<LaundryOrder[]> {
    const where: any = { propertyId };
    if (status) where.status = status;
    return this.orderRepo.find({
      where,
      relations: ['items', 'staff'],
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string, propertyId?: string): Promise<LaundryOrder> {
    const order = await this.orderRepo.findOne({
      where: propertyId ? { id, propertyId } : { id },
      relations: ['items', 'staff'],
    });
    if (!order) throw new NotFoundException('Laundry order not found');
    return order;
  }

  /**
   * An order linked to a booking room is billed on that booking (totalAmount re-derived in the
   * same transaction); the booking room must belong to dto.propertyId and its booking must not be
   * CANCELLED / NO_SHOW. Orders without a booking room (walk-in) stay separate.
   */
  async create(dto: CreateLaundryOrderDto, staffId: string): Promise<LaundryOrder> {
    return this.dataSource.transaction(async (manager) => {
      const totalAmount = round2(
        dto.items.reduce(
          (sum, item) => sum + item.quantity * item.pricePerUnit,
          0,
        ),
      );

      let roomId = dto.roomId;
      let bookingId: string | undefined;
      if (dto.bookingRoomId) {
        const bookingRoom = await manager
          .getRepository(BookingRoom)
          .createQueryBuilder('bookingRoom')
          .innerJoin('bookingRoom.booking', 'booking')
          .where('bookingRoom.id = :id', { id: dto.bookingRoomId })
          .andWhere('booking.propertyId = :propertyId', {
            propertyId: dto.propertyId,
          })
          .getOne();
        if (!bookingRoom) throw new NotFoundException('Booking room not found');
        if (roomId && roomId !== bookingRoom.roomId) {
          throw new BadRequestException(
            'roomId does not match the booking room',
          );
        }
        roomId = bookingRoom.roomId;
        bookingId = bookingRoom.bookingId;
      }

      const insert = async () => {
        const savedOrder = await manager.save(
          LaundryOrder,
          manager.create(LaundryOrder, {
            propertyId: dto.propertyId,
            bookingRoomId: dto.bookingRoomId,
            roomId,
            guestName: dto.guestName,
            roomNumber: dto.roomNumber,
            notes: dto.notes,
            staffId,
            totalAmount,
            status: LaundryStatus.PENDING,
          }),
        );
        for (const itemDto of dto.items) {
          const item = manager.create(LaundryOrderItem, {
            ...itemDto,
            orderId: savedOrder.id,
          });
          await manager.save(LaundryOrderItem, item);
        }
        return savedOrder;
      };
      const savedOrder = bookingId
        ? await addBookingCharge(manager, { bookingId }, insert)
        : await insert();

      return manager.findOne(LaundryOrder, {
        where: { id: savedOrder.id },
        relations: ['items', 'staff'],
      }) as Promise<LaundryOrder>;
    });
  }

  /** Loads and row-locks an order (of the property, when given) inside a transaction. */
  private async lockOrder(
    manager: EntityManager,
    id: string,
    propertyId?: string,
  ): Promise<LaundryOrder> {
    const order = await manager.findOne(LaundryOrder, {
      where: scoped(id, propertyId),
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) throw new NotFoundException('Laundry order not found');
    return order;
  }

  /** Runs `change` and re-derives the totals of the booking the order is billed on, if any. */
  private async withBookingTotals(
    manager: EntityManager,
    bookingRoomId: string | undefined | null,
    change: () => Promise<unknown>,
  ): Promise<void> {
    const bookingRoom = bookingRoomId
      ? await manager.findOne(BookingRoom, {
          where: { id: bookingRoomId },
          select: ['id', 'bookingId'],
        })
      : null;
    if (!bookingRoom) {
      await change();
      return;
    }
    await recalculateBookingTotals(manager, bookingRoom.bookingId, change);
  }

  async updateStatus(
    id: string,
    dto: UpdateLaundryStatusDto,
    staffId: string,
    propertyId?: string,
  ): Promise<LaundryOrder> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const order = await this.lockOrder(manager, id, propertyId);
      const cancelling =
        dto.status === LaundryStatus.CANCELLED &&
        order.status !== LaundryStatus.CANCELLED;

      if (dto.status !== order.status) {
        const allowed = LAUNDRY_TRANSITIONS[order.status] ?? [];
        if (!allowed.includes(dto.status)) {
          throw new BadRequestException(
            `Cannot change laundry order from "${order.status}" to "${dto.status}". Allowed: ${allowed.join(', ') || 'none'}`,
          );
        }
        if (dto.status === LaundryStatus.DELIVERED) {
          order.deliveredAt = new Date();
        }
      }

      order.status = dto.status;
      if (dto.notes) order.notes = dto.notes;
      order.staffId = staffId;

      // A cancelled order drops off the booking's bill.
      const save = () => manager.save(LaundryOrder, order);
      if (cancelling) {
        await this.withBookingTotals(manager, order.bookingRoomId, save);
      } else {
        await save();
      }

      return manager.findOne(LaundryOrder, {
        where: { id: order.id },
        relations: ['items', 'staff'],
      }) as Promise<LaundryOrder>;
    });

    this.eventsGateway.emitLaundryUpdated(saved.propertyId, {
      orderId: id,
      status: dto.status,
    });

    return saved;
  }

  async delete(id: string, propertyId?: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const order = await this.lockOrder(manager, id, propertyId);
      if (order.status !== LaundryStatus.PENDING) {
        throw new BadRequestException('Only PENDING orders can be deleted');
      }
      // Items go with the order (ON DELETE CASCADE).
      await this.withBookingTotals(manager, order.bookingRoomId, () =>
        manager.delete(LaundryOrder, { id: order.id }),
      );
    });
  }
}
