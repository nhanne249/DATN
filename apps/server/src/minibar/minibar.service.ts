import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { BookingRoom } from '../booking/entities/booking-room.entity';
import { addBookingCharge } from '../booking/booking-helpers';
import { Room } from '../room/entities/room.entity';
import { MinibarItem } from './entities/minibar-item.entity';
import {
  MinibarTransaction,
  MinibarTransactionType,
} from './entities/minibar-transaction.entity';
import {
  CreateMinibarItemDto,
  UpdateMinibarItemDto,
  CreateMinibarTransactionDto,
} from './dto/minibar.dto';

const scoped = (id: string, propertyId?: string) =>
  propertyId ? { id, propertyId } : { id };

@Injectable()
export class MinibarService {
  constructor(
    @InjectRepository(MinibarItem)
    private readonly itemRepo: Repository<MinibarItem>,
    @InjectRepository(MinibarTransaction)
    private readonly txRepo: Repository<MinibarTransaction>,
    private readonly dataSource: DataSource,
  ) {}

  // Items (catalog)
  async findAllItems(propertyId: string): Promise<MinibarItem[]> {
    return this.itemRepo.find({
      where: { propertyId },
      order: { name: 'ASC' },
    });
  }

  async findActiveItems(propertyId: string): Promise<MinibarItem[]> {
    return this.itemRepo.find({
      where: { propertyId, isActive: true },
      order: { name: 'ASC' },
    });
  }

  async createItem(dto: CreateMinibarItemDto): Promise<MinibarItem> {
    const item = this.itemRepo.create({ ...dto, unit: dto.unit ?? 'cái' });
    return this.itemRepo.save(item);
  }

  async updateItem(
    id: string,
    dto: UpdateMinibarItemDto,
    propertyId?: string,
  ): Promise<MinibarItem> {
    const item = await this.itemRepo.findOne({ where: scoped(id, propertyId) });
    if (!item) throw new NotFoundException('Minibar item not found');
    Object.assign(item, dto);
    return this.itemRepo.save(item);
  }

  /**
   * Deleting an item cascades to its transactions, so an item whose consumption is billed on a
   * booking is kept (deactivate it instead) — deleting it would silently rewrite that bill.
   */
  async deleteItem(id: string, propertyId?: string): Promise<void> {
    const item = await this.itemRepo.findOne({ where: scoped(id, propertyId) });
    if (!item) throw new NotFoundException('Minibar item not found');
    const billed = await this.txRepo
      .createQueryBuilder('tx')
      .innerJoin(BookingRoom, 'br', 'br.id = tx.bookingRoomId')
      .where('tx.itemId = :itemId', { itemId: item.id })
      .andWhere('tx.type = :consume', {
        consume: MinibarTransactionType.CONSUME,
      })
      .getExists();
    if (billed) {
      throw new BadRequestException(
        'This item has been charged to bookings and cannot be deleted; deactivate it instead.',
      );
    }
    await this.itemRepo.remove(item);
  }

  // Transactions (consume / restock)
  async findTransactions(
    propertyId: string,
    roomId?: string,
    bookingRoomId?: string,
  ): Promise<MinibarTransaction[]> {
    const where: any = { propertyId };
    if (roomId) where.roomId = roomId;
    if (bookingRoomId) where.bookingRoomId = bookingRoomId;
    return this.txRepo.find({
      where,
      relations: ['item', 'staff', 'room', 'bookingRoom', 'bookingRoom.booking'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * The item, booking room and room must all belong to dto.propertyId. Minibar items carry
   * no stock level, so the transaction row is the only write; validation and insert share
   * one DB transaction so the checked references can't change in between.
   * A CONSUME linked to a booking room is billed on that booking: its totals are re-derived in
   * the same transaction, and CANCELLED / NO_SHOW bookings are refused (CHECKED_OUT is allowed).
   */
  async createTransaction(
    dto: CreateMinibarTransactionDto,
    staffId: string,
  ): Promise<MinibarTransaction> {
    return this.dataSource.transaction(async (manager) => {
      const item = await manager.findOne(MinibarItem, {
        where: { id: dto.itemId, propertyId: dto.propertyId },
      });
      if (!item) throw new NotFoundException('Minibar item not found');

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
          throw new BadRequestException('roomId does not match the booking room');
        }
        roomId = bookingRoom.roomId;
        bookingId = bookingRoom.bookingId;
      } else if (roomId) {
        const roomExists = await manager
          .getRepository(Room)
          .createQueryBuilder('room')
          .innerJoin('room.roomType', 'roomType')
          .where('room.id = :id', { id: roomId })
          .andWhere('roomType.propertyId = :propertyId', {
            propertyId: dto.propertyId,
          })
          .getExists();
        if (!roomExists) throw new NotFoundException('Room not found');
      }

      const unitPrice = Number(item.price) || 0;
      const totalPrice =
        dto.type === MinibarTransactionType.CONSUME
          ? Math.round(unitPrice * dto.quantity * 100) / 100
          : 0;

      const tx = manager.create(MinibarTransaction, {
        ...dto,
        roomId,
        staffId,
        unitPrice,
        totalPrice,
      });
      const save = () => manager.save(MinibarTransaction, tx);
      if (!bookingId || dto.type !== MinibarTransactionType.CONSUME) {
        return save();
      }
      return addBookingCharge(manager, { bookingId }, save);
    });
  }

  async getConsumptionSummary(
    propertyId: string,
    bookingRoomId: string,
  ): Promise<{ totalAmount: number; items: MinibarTransaction[] }> {
    const items = await this.txRepo.find({
      where: {
        propertyId,
        bookingRoomId,
        type: MinibarTransactionType.CONSUME,
      },
      relations: ['item'],
    });
    const totalAmount = items.reduce(
      (sum, t) => sum + (Number(t.totalPrice) || 0),
      0,
    );
    return { totalAmount, items };
  }
}
