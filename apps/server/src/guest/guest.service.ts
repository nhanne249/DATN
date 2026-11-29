import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Guest } from './entities/guest.entity';
import { Booking } from '../booking/entities/booking.entity';
import { CreateGuestDto } from './dto/create-guest.dto';
import { UpdateGuestDto } from './dto/update-guest.dto';

@Injectable()
export class GuestService {
  constructor(
    @InjectRepository(Guest)
    private readonly repo: Repository<Guest>,
  ) {}

  async create(dto: CreateGuestDto): Promise<Guest> {
    const guest = this.repo.create(dto);
    return await this.repo.save(guest);
  }

  async findAll(
    propertyId?: string,
  ): Promise<Array<Guest & { _count: { bookings: number } }>> {
    const where = propertyId ? { propertyId } : {};
    const guests = await this.repo.find({
      where,
      relations: ['bookings'],
      order: { createdAt: 'DESC' },
    });
    return guests.map((guest) => ({
      ...guest,
      bookings: [...(guest.bookings ?? [])].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
      _count: {
        bookings: guest.bookings?.length ?? 0,
      },
    }));
  }

  async findOne(id: string, propertyId?: string): Promise<Guest> {
    const guest = await this.repo.findOne({
      where: { id, ...(propertyId ? { propertyId } : {}) },
    });
    if (!guest) throw new NotFoundException('Guest not found');
    return guest;
  }

  async update(
    id: string,
    dto: UpdateGuestDto,
    propertyId?: string,
  ): Promise<Guest> {
    const guest = await this.findOne(id, propertyId);
    Object.assign(guest, dto);
    return await this.repo.save(guest);
  }

  async remove(id: string, propertyId?: string): Promise<void> {
    const guest = await this.findOne(id, propertyId);
    const bookings = await this.repo.manager.count(Booking, {
      where: { guestId: guest.id },
    });
    if (bookings > 0) {
      throw new BadRequestException(
        `Cannot delete guest "${guest.name}" because they have ${bookings} booking(s). Bookings and payments are kept as history.`,
      );
    }
    await this.repo.remove(guest);
  }
}
