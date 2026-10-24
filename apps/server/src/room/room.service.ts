import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RoomType } from './entities/room-type.entity';
import { Room, RoomStatus } from './entities/room.entity';
import { BookingRoom } from '../booking/entities/booking-room.entity';
import { CreateRoomTypeDto } from './dto/create-room-type.dto';
import { UpdateRoomTypeDto } from './dto/update-room-type.dto';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';

@Injectable()
export class RoomService {
  constructor(
    @InjectRepository(RoomType)
    private readonly roomTypeRepo: Repository<RoomType>,
    @InjectRepository(Room)
    private readonly roomRepo: Repository<Room>,
  ) {}

  // RoomType CRUD
  async createType(dto: CreateRoomTypeDto): Promise<RoomType> {
    const roomType = this.roomTypeRepo.create(dto);
    return await this.roomTypeRepo.save(roomType);
  }

  async findAllTypes(propertyId?: string): Promise<RoomType[]> {
    const where = propertyId ? { propertyId } : {};
    return await this.roomTypeRepo.find({ where, relations: ['rooms'] });
  }

  async findOneType(id: string, propertyId?: string): Promise<RoomType> {
    const roomType = await this.roomTypeRepo.findOne({
      where: { id, ...(propertyId ? { propertyId } : {}) },
      relations: ['rooms'],
    });
    if (!roomType) throw new NotFoundException('Room type not found');
    return roomType;
  }

  async updateType(
    id: string,
    dto: UpdateRoomTypeDto,
    propertyId?: string,
  ): Promise<RoomType> {
    const roomType = await this.findOneType(id, propertyId);
    // Only the type's own columns; the loaded `rooms` relation must not be re-saved.
    if (Object.keys(dto).length > 0)
      await this.roomTypeRepo.update(roomType.id, dto);
    return this.findOneType(roomType.id, propertyId);
  }

  async removeType(id: string, propertyId?: string): Promise<void> {
    const roomType = await this.findOneType(id, propertyId);
    // Prevent deletion if rooms exist under this type (cascade would destroy booking data)
    if (roomType.rooms && roomType.rooms.length > 0) {
      throw new BadRequestException(
        `Cannot delete room type "${roomType.name}" because it has ${roomType.rooms.length} room(s). Remove all rooms first.`,
      );
    }
    await this.roomTypeRepo.remove(roomType);
  }

  // Room CRUD
  async createRoom(dto: CreateRoomDto): Promise<Room> {
    const room = this.roomRepo.create(dto);
    return await this.roomRepo.save(room);
  }

  async findAllRooms(
    roomTypeId?: string,
    propertyId?: string,
  ): Promise<Room[]> {
    const where: {
      roomTypeId?: string;
      roomType?: { propertyId: string };
    } = {};
    if (roomTypeId) where.roomTypeId = roomTypeId;
    if (propertyId) where.roomType = { propertyId };

    return await this.roomRepo.find({
      where,
      relations: ['roomType'],
      order: { roomNumber: 'ASC' },
    });
  }

  async findOneRoom(id: string, propertyId?: string): Promise<Room> {
    const room = await this.roomRepo.findOne({
      where: { id, ...(propertyId ? { roomType: { propertyId } } : {}) },
      relations: ['roomType', 'roomAssets', 'roomAssets.schema'],
    });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  async updateRoom(
    id: string,
    dto: UpdateRoomDto,
    propertyId?: string,
  ): Promise<Room> {
    const room = await this.findOneRoom(id, propertyId);
    if (dto.roomTypeId && dto.roomTypeId !== room.roomTypeId) {
      const targetType = await this.roomTypeRepo.findOne({
        where: { id: dto.roomTypeId, propertyId: room.roomType.propertyId },
        select: ['id'],
      });
      if (!targetType)
        throw new BadRequestException('Room type not found in this property');
    }
    // update() rather than save(): the loaded roomType relation would override a roomTypeId change
    if (Object.keys(dto).length > 0) await this.roomRepo.update(room.id, dto);
    return this.findOneRoom(room.id, propertyId);
  }

  async removeRoom(id: string, propertyId?: string): Promise<void> {
    const room = await this.findOneRoom(id, propertyId);
    if (room.status === RoomStatus.OCCUPIED) {
      throw new BadRequestException(
        'Cannot delete an occupied room. Check out guests first.',
      );
    }
    const bookings = await this.roomRepo.manager.count(BookingRoom, {
      where: { roomId: room.id },
    });
    if (bookings > 0) {
      throw new BadRequestException(
        `Cannot delete room ${room.roomNumber} because it appears in ${bookings} booking(s). Set it to BLOCKED instead.`,
      );
    }
    await this.roomRepo.remove(room);
  }
}
