import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { BookingService } from '../booking/booking.service';
import { BookingStatus } from '../booking/entities/booking.entity';
import {
  addDaysToKey,
  diffDateKeys,
  stayFromDateKeys,
  toDateKey,
  withBookingCode,
} from '../booking/booking-helpers';
import {
  findBusyRoomIds,
  OUT_OF_SERVICE_ROOM_STATUSES,
  pickFreeRooms,
} from '../booking/room-availability';
import { vnToday } from '../common/utils/date.util';
import { Guest } from '../guest/entities/guest.entity';
import { Property } from '../property/entities/property.entity';
import { Room } from '../room/entities/room.entity';
import { RoomType } from '../room/entities/room-type.entity';
import { RoomAsset } from '../asset/entities/room-asset.entity';
import { WebsiteConfig } from './entities/website-config.entity';
import { CreatePublicBookingDto } from './dto/public-booking.dto';

export interface PublicRoomType extends RoomType {
  rooms: Room[];
  availableCount: number;
  assets?: Array<{
    name: string;
    quantity: number;
    schemaName: string;
  }>;
}

const MAX_PUBLIC_NIGHTS = 30;
const MAX_DAYS_AHEAD = 365;

@Injectable()
export class PublicService {
  constructor(
    private readonly bookingService: BookingService,
    private readonly dataSource: DataSource,
    @InjectRepository(WebsiteConfig)
    private readonly configRepo: Repository<WebsiteConfig>,
    @InjectRepository(RoomType)
    private readonly roomTypeRepo: Repository<RoomType>,
    @InjectRepository(RoomAsset)
    private readonly roomAssetRepo: Repository<RoomAsset>,
  ) {}

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    );
  }

  private pickString(record: Record<string, unknown>, key: string): string {
    const value = record[key];
    return typeof value === 'string' ? value : '';
  }

  private aggregateRoomAssets(
    assetsByRoom: Record<string, RoomAsset[]>,
    roomIds: string[],
  ): Array<{ name: string; quantity: number; schemaName: string }> {
    const assetMap = new Map<
      string,
      { name: string; quantity: number; schemaName: string }
    >();

    for (const roomId of roomIds) {
      const assets = assetsByRoom[roomId] || [];
      for (const asset of assets) {
        const key = `${asset.schemaId}-${asset.name}`;
        if (assetMap.has(key)) {
          assetMap.get(key)!.quantity += asset.quantity;
        } else {
          assetMap.set(key, {
            name: asset.name,
            quantity: asset.quantity,
            schemaName: asset.schema?.name || '',
          });
        }
      }
    }

    return Array.from(assetMap.values());
  }

  /**
   * Public sites are served only for approved (active) properties with an active website
   * config, looked up by property slug (or id, or the configured domain).
   */
  /**
   * Public pages are served for active hotels only. A website config is optional (defaults are
   * used without one) but a hotel that switched its website off is hidden. Custom domains are
   * resolved through the website config.
   */
  private async resolvePropertyBySlug(
    slug: string,
  ): Promise<{ property: Property; config: WebsiteConfig | null }> {
    const value = (slug || '').trim().toLowerCase();
    if (!value || value.length > 255)
      throw new NotFoundException('Property not found');

    const propertyQuery = this.dataSource
      .getRepository(Property)
      .createQueryBuilder('property')
      .where('property.status = :active', { active: 'active' });
    if (this.isUuid(value)) {
      propertyQuery.andWhere('(property.id = :id OR LOWER(property.slug) = :slug)', {
        id: value,
        slug: value,
      });
    } else {
      propertyQuery.andWhere('LOWER(property.slug) = :slug', { slug: value });
    }

    let property = await propertyQuery.getOne();
    let config: WebsiteConfig | null = null;
    if (property) {
      config = await this.configRepo.findOne({
        where: { propertyId: property.id },
        order: { createdAt: 'ASC' },
      });
    } else if (!this.isUuid(value)) {
      config = await this.configRepo
        .createQueryBuilder('config')
        .innerJoinAndSelect('config.property', 'property')
        .where("config.domain <> '' AND LOWER(config.domain) = :domain", { domain: value })
        .andWhere('property.status = :active', { active: 'active' })
        .orderBy('config.createdAt', 'ASC')
        .getOne();
      property = config?.property ?? null;
    }

    if (!property || (config && !config.isActive)) {
      throw new NotFoundException('Property not found');
    }
    return { property, config };
  }

  /**
   * Validates a public stay (date-only or ISO values, read as Vietnam calendar dates) and turns
   * it into instants at the property's check-in / check-out times.
   */
  private parsePublicStay(
    checkIn: string | undefined,
    checkOut: string | undefined,
    property: Property,
  ) {
    if (!checkIn || !checkOut) {
      throw new BadRequestException('checkIn and checkOut are required');
    }
    const checkInKey = toDateKey(checkIn);
    const checkOutKey = toDateKey(checkOut);
    if (!checkInKey || !checkOutKey) {
      throw new BadRequestException(
        'checkIn and checkOut must be valid dates (yyyy-MM-dd)',
      );
    }

    const today = vnToday();
    if (checkInKey < today)
      throw new BadRequestException('checkIn cannot be in the past');
    if (checkOutKey <= checkInKey)
      throw new BadRequestException('checkOut must be after checkIn');
    if (diffDateKeys(checkInKey, checkOutKey) > MAX_PUBLIC_NIGHTS) {
      throw new BadRequestException(
        `A stay cannot exceed ${MAX_PUBLIC_NIGHTS} nights`,
      );
    }
    if (checkInKey > addDaysToKey(today, MAX_DAYS_AHEAD)) {
      throw new BadRequestException(
        `Bookings can be made at most ${MAX_DAYS_AHEAD} days ahead`,
      );
    }

    return stayFromDateKeys(checkInKey, checkOutKey, property);
  }

  async getPublicConfig(slug: string) {
    const { property, config } = await this.resolvePropertyBySlug(slug);
    const hero =
      config?.heroSection && typeof config.heroSection === 'object'
        ? (config.heroSection as Record<string, unknown>)
        : {};
    const features = Array.isArray(config?.features) ? config.features : [];
    const publicConfig: Partial<WebsiteConfig> = config ? { ...config } : {};
    delete publicConfig.property;

    return {
      ...publicConfig,
      property: {
        id: property.id,
        name: property.name,
        slug: property.slug,
        phone: property.phone,
        email: property.email,
        address: property.address,
        logo: property.logo,
        checkInTime: property.checkInTime,
        checkOutTime: property.checkOutTime,
        timezone: property.timezone,
        currency: property.currency,
      },
      hotelName: this.pickString(hero, 'title') || property.name,
      tagline: this.pickString(hero, 'subtitle'),
      description: this.pickString(hero, 'description'),
      bannerUrl: this.pickString(hero, 'bannerUrl') || null,
      primaryColor: this.pickString(hero, 'primaryColor') || '#2563eb',
      accentColor: this.pickString(hero, 'accentColor') || '#10b981',
      amenities: features,
      promotions: [],
    };
  }

  private async loadPublicRoomTypes(
    property: Property,
  ): Promise<PublicRoomType[]> {
    const roomTypes = await this.roomTypeRepo.find({
      where: { propertyId: property.id, isActive: true },
      relations: ['rooms'],
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });

    // Fetch all room assets for this property
    const allRoomIds = roomTypes.flatMap((rt) =>
      (rt.rooms || []).map((r) => r.id),
    );
    let allAssets: RoomAsset[] = [];
    if (allRoomIds.length > 0) {
      allAssets = await this.roomAssetRepo.find({
        where: { roomId: In(allRoomIds) },
        relations: ['schema'],
      });
    }

    // Group assets by roomId
    const assetsByRoom: Record<string, RoomAsset[]> = {};
    for (const asset of allAssets) {
      if (!assetsByRoom[asset.roomId]) assetsByRoom[asset.roomId] = [];
      assetsByRoom[asset.roomId].push(asset);
    }

    return roomTypes.map((roomType): PublicRoomType => {
      // Only rooms that are out of service are hidden; housekeeping states (OCCUPIED, CLEANING)
      // say nothing about future dates.
      const sellableRooms = (roomType.rooms || []).filter(
        (room) => !OUT_OF_SERVICE_ROOM_STATUSES.includes(room.status),
      );

      // Attach assets to each room
      const roomsWithAssets = sellableRooms.map((room) => ({
        ...room,
        assets: assetsByRoom[room.id] || [],
      }));

      return {
        ...roomType,
        rooms: roomsWithAssets,
        availableCount: sellableRooms.length,
        assets: this.aggregateRoomAssets(
          assetsByRoom,
          sellableRooms.map((r) => r.id),
        ),
      };
    });
  }

  async getPublicRooms(slug: string): Promise<PublicRoomType[]> {
    const { property } = await this.resolvePropertyBySlug(slug);
    return this.loadPublicRoomTypes(property);
  }

  async getAvailability(slug: string, checkIn: string, checkOut: string) {
    const { property } = await this.resolvePropertyBySlug(slug);
    const stay = this.parsePublicStay(checkIn, checkOut, property);

    const roomTypes = await this.loadPublicRoomTypes(property);
    const busy = await findBusyRoomIds(
      this.dataSource.manager,
      roomTypes.flatMap((roomType) => roomType.rooms.map((room) => room.id)),
      stay.checkIn,
      stay.checkOut,
    );

    return roomTypes
      .map((roomType) => {
        const availableRooms = roomType.rooms.filter(
          (room) => !busy.has(room.id),
        );
        return {
          ...roomType,
          rooms: availableRooms,
          availableCount: availableRooms.length,
        };
      })
      .filter((roomType) => roomType.availableCount > 0);
  }

  async createPublicBooking(slug: string, dto: CreatePublicBookingDto) {
    const { property } = await this.resolvePropertyBySlug(slug);
    const stay = this.parsePublicStay(dto.checkIn, dto.checkOut, property);

    const roomType = await this.roomTypeRepo.findOne({
      where: { id: dto.roomTypeId, propertyId: property.id, isActive: true },
    });
    if (!roomType) {
      throw new NotFoundException('Room type not found');
    }

    const guestName = dto.guestName.trim();
    const guestPhone = dto.guestPhone.replace(/\s+/g, '');
    const guestEmail = dto.guestEmail?.trim() || undefined;

    const booking = await withBookingCode((bookingCode) =>
      this.dataSource.transaction(async (manager) => {
        // Locks the room type's rooms, so two guests can't grab the last room concurrently.
        const [room] = await pickFreeRooms(
          manager,
          property.id,
          roomType.id,
          stay.checkIn,
          stay.checkOut,
        );
        if (!room) {
          throw new BadRequestException(
            'No available room for the selected dates',
          );
        }

        const guest =
          (await manager.findOne(Guest, {
            where: { propertyId: property.id, phone: guestPhone },
          })) ||
          (guestEmail
            ? await manager.findOne(Guest, {
                where: { propertyId: property.id, email: guestEmail },
              })
            : null) ||
          (await manager.save(
            manager.create(Guest, {
              propertyId: property.id,
              name: guestName,
              phone: guestPhone,
              email: guestEmail,
            }),
          ));

        return this.bookingService.insertBooking(manager, {
          bookingCode,
          propertyId: property.id,
          guestId: guest.id,
          checkIn: stay.checkIn,
          checkOut: stay.checkOut,
          status: BookingStatus.PENDING,
          source: 'website',
          notes: dto.notes?.trim() || undefined,
          adults: dto.adults ?? 1,
          children: dto.children ?? 0,
          rooms: [
            {
              roomId: room.id,
              priceAtBooking: Number(roomType.basePrice || 0),
            },
          ],
        });
      }),
    );

    return {
      id: booking.id,
      bookingCode: booking.bookingCode,
      code: booking.bookingCode,
      status: booking.status,
      message: 'Booking created successfully',
    };
  }
}
