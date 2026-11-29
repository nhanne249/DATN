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
import { normalizeAmenities } from './website.service';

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
      propertyQuery.andWhere(
        '(property.id = :id OR LOWER(property.slug) = :slug)',
        {
          id: value,
          slug: value,
        },
      );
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
        .where("config.domain <> '' AND LOWER(config.domain) = :domain", {
          domain: value,
        })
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

  private parsePromotions(raw: unknown) {
    if (!Array.isArray(raw)) return [];
    const result: Array<{
      title: string;
      description?: string;
      discount?: number | string;
      validUntil?: string;
    }> = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      if (!title) continue;
      const promo: {
        title: string;
        description?: string;
        discount?: number | string;
        validUntil?: string;
      } = { title };
      if (typeof rec.description === 'string' && rec.description.trim()) {
        promo.description = rec.description.trim();
      }
      if (
        rec.discount !== undefined &&
        rec.discount !== null &&
        String(rec.discount).trim() !== ''
      ) {
        const numeric = Number(rec.discount);
        promo.discount = Number.isFinite(numeric)
          ? numeric
          : String(rec.discount).trim();
      }
      if (typeof rec.validUntil === 'string' && rec.validUntil.trim()) {
        const validUntil = rec.validUntil.trim();
        if (!Number.isNaN(Date.parse(validUntil))) {
          promo.validUntil = validUntil;
        }
      }
      result.push(promo);
    }
    return result;
  }

  async getPublicConfig(slug: string) {
    const { property, config } = await this.resolvePropertyBySlug(slug);
    const hero =
      config?.heroSection && typeof config.heroSection === 'object'
        ? (config.heroSection as Record<string, unknown>)
        : {};
    const social =
      config?.socialLinks && typeof config.socialLinks === 'object'
        ? (config.socialLinks as Record<string, unknown>)
        : {};
    const amenities = normalizeAmenities(config?.features);
    const promotions = this.parsePromotions(hero.promotions);

    const activeRoomTypes =
      (await this.roomTypeRepo.find({
        where: { propertyId: property.id, isActive: true },
        relations: ['rooms'],
      })) ?? [];
    const totalRooms = activeRoomTypes.reduce(
      (sum, rt) =>
        sum +
        (rt.rooms || []).filter(
          (room) => !OUT_OF_SERVICE_ROOM_STATUSES.includes(room.status),
        ).length,
      0,
    );

    const publicConfig: Partial<WebsiteConfig> = config ? { ...config } : {};
    delete publicConfig.property;

    const facebookUrl =
      this.pickString(social, 'facebookUrl') ||
      this.pickString(social, 'facebook');
    const instagramUrl =
      this.pickString(social, 'instagramUrl') ||
      this.pickString(social, 'instagram');
    const googleMapsUrl =
      this.pickString(social, 'googleMapsUrl') ||
      this.pickString(social, 'googleMaps');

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
      address: this.pickString(hero, 'address') || property.address || '',
      phone: this.pickString(hero, 'phone') || property.phone || '',
      email: this.pickString(hero, 'email') || property.email || '',
      logoUrl: this.pickString(hero, 'logoUrl') || property.logo || null,
      bannerUrl:
        this.pickString(hero, 'bannerUrl') ||
        this.pickString(hero, 'imageUrl') ||
        null,
      primaryColor: this.pickString(hero, 'primaryColor') || '#2563eb',
      accentColor: this.pickString(hero, 'accentColor') || '#10b981',
      amenities,
      promotions,
      socialLinks: {
        ...(facebookUrl ? { facebookUrl } : {}),
        ...(instagramUrl ? { instagramUrl } : {}),
        ...(googleMapsUrl ? { googleMapsUrl } : {}),
      },
      googleMapsUrl,
      facebookUrl,
      instagramUrl,
      metaTitle: this.pickString(hero, 'metaTitle'),
      metaDescription: this.pickString(hero, 'metaDescription'),
      stats: {
        totalRooms,
        roomTypesCount: activeRoomTypes.length,
        amenitiesCount: amenities.length,
      },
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

      return {
        ...roomType,
        rooms: sellableRooms,
        availableCount: sellableRooms.length,
        assets: this.aggregateRoomAssets(
          assetsByRoom,
          sellableRooms.map((r) => r.id),
        ),
      };
    });
  }

  /** Public payload: room photos only — no room numbers, statuses, notes or per-room assets. */
  private toPublicRoomType(roomType: PublicRoomType) {
    return {
      ...roomType,
      rooms: roomType.rooms.map((room) => ({ photos: room.photos ?? [] })),
    };
  }

  async getPublicRooms(slug: string) {
    const { property } = await this.resolvePropertyBySlug(slug);
    const roomTypes = await this.loadPublicRoomTypes(property);
    return roomTypes.map((roomType) => this.toPublicRoomType(roomType));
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
        return this.toPublicRoomType({
          ...roomType,
          rooms: availableRooms,
          availableCount: availableRooms.length,
        });
      })
      .filter((roomType) => roomType.availableCount > 0);
  }

  /** What the website visitor typed, when it differs from the guest profile matched by phone. */
  private bookerContactNote(
    guest: Guest,
    name: string,
    email?: string,
  ): string | undefined {
    const same = (a?: string | null, b?: string) =>
      (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
    const differs =
      !same(guest.name, name) || (!!email && !same(guest.email, email));
    if (!differs) return undefined;
    return `[Website] Người đặt: ${name}${email ? ` · ${email}` : ''}`;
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
    const adults = dto.adults ?? 1;
    const children = dto.children ?? 0;
    if (adults > roomType.maxAdults || children > roomType.maxChildren) {
      throw new BadRequestException(
        `${roomType.name} fits at most ${roomType.maxAdults} adult(s) and ${roomType.maxChildren} child(ren)`,
      );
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

        // The phone the visitor typed identifies the guest; an e-mail alone could attach the
        // booking to someone else's profile and drop the booker's own phone number.
        const existing = await manager.findOne(Guest, {
          where: { propertyId: property.id, phone: guestPhone },
        });
        const guest =
          existing ??
          (await manager.save(
            manager.create(Guest, {
              propertyId: property.id,
              name: guestName,
              phone: guestPhone,
              email: guestEmail,
            }),
          ));
        const contactNote = existing
          ? this.bookerContactNote(existing, guestName, guestEmail)
          : undefined;
        const notes =
          [dto.notes?.trim(), contactNote].filter(Boolean).join('\n') ||
          undefined;

        return this.bookingService.insertBooking(manager, {
          bookingCode,
          propertyId: property.id,
          guestId: guest.id,
          checkIn: stay.checkIn,
          checkOut: stay.checkOut,
          status: BookingStatus.PENDING,
          source: 'website',
          notes,
          adults,
          children,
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
