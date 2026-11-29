import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import {
  DataSource,
  EntityManager,
  In,
  LessThan,
  MoreThan,
  Not,
  Raw,
  Repository,
} from 'typeorm';
import { OtaChannel } from './entities/ota-channel.entity';
import { OtaMapping } from './entities/ota-mapping.entity';
import { SyncLog, SyncDirection, SyncStatus } from './entities/sync-log.entity';
import {
  CreateOtaChannelDto,
  UpdateOtaChannelDto,
  CreateOtaMappingDto,
  OtaWebhookDto,
  ChannexBooking,
  ChannexCustomer,
  ChannexWebhookBody,
  OtaWebhookHeaders,
  PushAriBodyDto,
} from './dto/ota.dto';
import { RoomType } from '../room/entities/room-type.entity';
import { Room } from '../room/entities/room.entity';
import { Guest } from '../guest/entities/guest.entity';
import { Property } from '../property/entities/property.entity';
import {
  Booking,
  BookingStatus,
  UnassignedRoom,
} from '../booking/entities/booking.entity';
import { BookingRoom } from '../booking/entities/booking-room.entity';
import {
  addDaysToKey,
  applyBookingCancellation,
  applyBookingTotals,
  BOOKING_CODE_INDEX,
  CANCELLABLE_BOOKING_STATUSES,
  computeRoomCharge,
  diffDateKeys,
  isUniqueViolation,
  round2,
  stayFromDateKeys,
  toDateKey,
} from '../booking/booking-helpers';
import {
  countBookedRoomsByNight,
  findBusyRoomIds,
  lockPropertyRooms,
  NON_BLOCKING_BOOKING_STATUSES,
  OUT_OF_SERVICE_ROOM_STATUSES,
  pickFreeRooms,
} from '../booking/room-availability';
import {
  countNights,
  startOfVnDay,
  toVnDateKey,
  vnToday,
} from '../common/utils/date.util';
import { UserPayload } from '../common/interfaces/request-with-user.interface';
import { ROLE } from '../user/enum/role';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  ChannexService,
  ChannexAvailabilityValue,
  ChannexRestrictionValue,
} from './providers/channex.service';

/** Credential keys that are never returned in clear text. */
const SECRET_CREDENTIAL_KEYS = [
  'apiKey',
  'webhookSecret',
  'apiSecret',
  'clientSecret',
  'secret',
  'password',
  'token',
  'accessToken',
];
const SECRET_MASK = '****';
const DEFAULT_ARI_DAYS = 90;
const MAX_ARI_DAYS = 500;
/** Signed webhooks whose x-hmac-timestamp is further off than this are rejected (replay). */
const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;
/** Channex webhook events that carry a booking revision; any other event is just acknowledged. */
const CHANNEX_BOOKING_EVENTS = new Set([
  'booking',
  'booking_new',
  'booking_modification',
  'booking_cancellation',
]);

type Credentials = Record<string, unknown>;

export interface ChannexSyncResult {
  success: boolean;
  action: string;
  bookingId?: string;
  overbooked?: boolean;
  unassignedRoomTypes?: string[];
  conflictingRooms?: string[];
  reason?: string;
}

interface RequestedRoom {
  roomTypeId?: string;
  label: string;
  /** Room total for the stay, when the OTA gives it per room */
  amount?: number;
}

interface WebhookSecurity {
  hasSignature: boolean;
  verified: boolean;
  missingSignatureAccepted: boolean;
  /** Which signature scheme was verified */
  scheme?: 'hmac-sha256-timestamp' | 'legacy-body-hmac';
  /** x-hmac-keys-256 labels, for auditing key rotation */
  keys?: string;
}

interface RevisionAck {
  revisionId: string;
  acknowledged: boolean;
  error?: string;
}

/** A Channex booking / booking revision normalized for the import logic. */
export interface OtaReservation {
  /** Channex booking id — the idempotent CHX- booking code is derived from it */
  externalId: string;
  revisionId?: string;
  channexPropertyId?: string;
  status: 'new' | 'modified' | 'cancelled';
  arrivalDate?: string;
  departureDate?: string;
  amount?: number;
  customer: { name?: string; email?: string; phone?: string };
  /** One entry per booked room; empty → single-mapping fallback */
  rooms: { externalRoomId?: string; amount?: number }[];
  adults?: number;
  children?: number;
  infants?: number;
  source: string;
  notes: string;
}

const parseAmount = (value?: string | number | null): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
};

const parseCount = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? Math.trunc(count) : undefined;
};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const appendNote = (notes: string | undefined, line: string) =>
  notes ? `${notes}\n${line}` : line;

/** Appends `[TAG <now>] body` unless the same body is already noted (repeated pulls / revisions). */
const appendNoteOnce = (
  notes: string | undefined,
  tag: string,
  body: string,
) =>
  notes?.includes(`] ${body}`)
    ? notes
    : appendNote(notes, `[${tag} ${new Date().toISOString()}] ${body}`);

/**
 * Channex booking / revision attributes → OtaReservation. The booking key is `booking_id`
 * (revisions) or `id` (bookings); unknown statuses are treated as a modification (upsert).
 */
export function mapChannexBooking(raw: ChannexBooking): OtaReservation {
  const externalId = text(raw.booking_id) ?? text(raw.id);
  if (!externalId)
    throw new BadRequestException('Channex booking has no booking id');

  const status =
    raw.status === 'new' || raw.status === 'cancelled'
      ? raw.status
      : 'modified';
  const customer: ChannexCustomer = raw.customer ?? {};
  const roomList = Array.isArray(raw.rooms) ? raw.rooms : [];
  const sumRooms = (key: 'adults' | 'children' | 'infants') => {
    const counts = roomList
      .map((room) => parseCount(room?.occupancy?.[key]))
      .filter((count): count is number => count !== undefined);
    return counts.length ? counts.reduce((a, b) => a + b, 0) : undefined;
  };

  const amount = parseAmount(raw.amount);
  const otaName = text(raw.ota_name);
  const otaCode = text(raw.ota_reservation_code);
  const currency = text(raw.currency);
  const arrivalHour = text(raw.arrival_hour);
  const reference = [
    `[Channex] ${otaName ?? 'OTA'}${otaCode ? ` #${otaCode}` : ''}`,
    ...(amount !== undefined && currency ? [`${raw.amount} ${currency}`] : []),
    ...(arrivalHour ? [`arrival ${arrivalHour}`] : []),
  ].join(' · ');

  return {
    externalId,
    revisionId: text(raw.booking_id) ? text(raw.id) : text(raw.revision_id),
    channexPropertyId: text(raw.property_id),
    status,
    arrivalDate: text(raw.arrival_date),
    departureDate: text(raw.departure_date),
    amount,
    customer: {
      name:
        [text(customer.name), text(customer.surname)]
          .filter(Boolean)
          .join(' ') || undefined,
      email: text(customer.mail),
      phone: text(customer.phone),
    },
    rooms: roomList.map((room) => ({
      externalRoomId: text(room?.room_type_id),
      amount: parseAmount(room?.amount),
    })),
    adults: parseCount(raw.occupancy?.adults) ?? sumRooms('adults'),
    children: parseCount(raw.occupancy?.children) ?? sumRooms('children'),
    infants: parseCount(raw.occupancy?.infants) ?? sumRooms('infants'),
    source: otaName ?? 'channex',
    notes: [text(raw.notes), reference].filter(Boolean).join('\n'),
  };
}

@Injectable()
export class OtaService {
  private readonly logger = new Logger(OtaService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly channexService: ChannexService,
    private readonly dataSource: DataSource,
    @InjectRepository(OtaChannel)
    private readonly otaChannelRepo: Repository<OtaChannel>,
    @InjectRepository(OtaMapping)
    private readonly otaMappingRepo: Repository<OtaMapping>,
    @InjectRepository(SyncLog)
    private readonly syncLogRepo: Repository<SyncLog>,
    @InjectRepository(RoomType)
    private readonly roomTypeRepo: Repository<RoomType>,
  ) {}

  // ===== ACCESS CONTROL =====

  private assertPropertyAccess(propertyId: string, actor?: UserPayload) {
    if (!actor) return;
    if (actor.role === ROLE.ADMIN) return;
    if (!actor.propertyId)
      throw new ForbiddenException('User is not assigned to any property');
    if (actor.propertyId !== propertyId)
      throw new ForbiddenException('You do not have access to this property');
  }

  // ===== SECRETS =====

  private maskSecret(value: string): string {
    return value.length > 8 ? `${SECRET_MASK}${value.slice(-4)}` : SECRET_MASK;
  }

  private isMaskedSecret(value: unknown): boolean {
    return typeof value === 'string' && value.startsWith(SECRET_MASK);
  }

  /** API view of a channel: secrets replaced by `****abcd` plus hasApiKey / hasWebhookSecret flags. */
  private toPublicChannel<T extends OtaChannel>(channel: T) {
    const raw = (
      channel.credentials && typeof channel.credentials === 'object'
        ? channel.credentials
        : {}
    ) as Credentials;
    const credentials: Credentials = { ...raw };
    for (const key of SECRET_CREDENTIAL_KEYS) {
      const value = credentials[key];
      if (typeof value === 'string' && value)
        credentials[key] = this.maskSecret(value);
    }
    return {
      ...channel,
      credentials: channel.credentials ? credentials : channel.credentials,
      hasApiKey: typeof raw.apiKey === 'string' && raw.apiKey.length > 0,
      hasWebhookSecret:
        typeof raw.webhookSecret === 'string' && raw.webhookSecret.length > 0,
    };
  }

  /**
   * Merges submitted credentials into the stored ones. Secrets sent back masked (or empty) keep
   * their stored value; `null` removes a key.
   */
  private mergeCredentials(
    existing: unknown,
    incoming?: Credentials,
  ): Credentials | undefined {
    const current = (
      existing && typeof existing === 'object' ? existing : undefined
    ) as Credentials | undefined;
    if (incoming === undefined) return current;
    const merged: Credentials = { ...(current ?? {}) };
    for (const [key, value] of Object.entries(incoming)) {
      if (value === null) {
        delete merged[key];
        continue;
      }
      if (
        SECRET_CREDENTIAL_KEYS.includes(key) &&
        (value === undefined || value === '' || this.isMaskedSecret(value))
      ) {
        continue;
      }
      merged[key] = value;
    }
    return merged;
  }

  // ===== WEBHOOK SIGNATURE =====

  private normalizeWebhookSignature(signature?: string): string | undefined {
    if (!signature) return undefined;
    const normalized = signature
      .replace(/^sha256=/i, '')
      .trim()
      .toLowerCase();
    return normalized || undefined;
  }

  private channelWebhookSecret(channel: OtaChannel): string | undefined {
    const credentials = channel.credentials as
      | Record<string, unknown>
      | undefined;
    const secret =
      typeof credentials?.webhookSecret === 'string'
        ? credentials.webhookSecret.trim()
        : '';
    return secret || undefined;
  }

  private resolveWebhookSecret(channel: OtaChannel): string | undefined {
    const perChannelSecret = this.channelWebhookSecret(channel);
    if (perChannelSecret) return perChannelSecret;
    const envSecret =
      this.config.get<string>('OTA_WEBHOOK_SECRET') ||
      this.config.get<string>('CHANNEX_WEBHOOK_SECRET') ||
      '';
    return envSecret.trim() || undefined;
  }

  private allowUnsignedWebhooks(): boolean {
    return this.config.get<string>('OTA_WEBHOOK_ALLOW_UNSIGNED') === 'true';
  }

  /** x-hmac-signature-256: one signature, or two (comma / space separated) during key rotation. */
  private parseWebhookSignatures(header?: string): string[] {
    if (!header) return [];
    return header
      .split(/[\s,]+/)
      .map((part) => this.normalizeWebhookSignature(part))
      .filter((part): part is string => !!part);
  }

  /** Constant-time comparison of hex signatures against the expected digest; true if ANY matches. */
  private matchesAnySignature(signatures: string[], expected: Buffer): boolean {
    let matched = false;
    for (const signature of signatures) {
      if (!/^[0-9a-f]{64}$/.test(signature)) continue;
      if (timingSafeEqual(Buffer.from(signature, 'hex'), expected))
        matched = true;
    }
    return matched;
  }

  /** x-hmac-timestamp must be unix epoch seconds within ±WEBHOOK_TOLERANCE_SECONDS of now. */
  private assertFreshWebhookTimestamp(header?: string): string {
    const timestamp = header?.trim();
    if (!timestamp || !/^\d{1,12}$/.test(timestamp)) {
      throw new UnauthorizedException(
        'Missing or invalid x-hmac-timestamp header',
      );
    }
    const skew = Math.abs(Date.now() / 1000 - Number(timestamp));
    if (skew > WEBHOOK_TOLERANCE_SECONDS) {
      throw new UnauthorizedException(
        'Webhook timestamp is outside the allowed window',
      );
    }
    return timestamp;
  }

  /**
   * Channex signing: lowercase hex HMAC-SHA256 of `${x-hmac-timestamp}.${raw body}`.
   * `allowLegacySignature` additionally accepts x-channex-signature / x-ota-signature
   * (HMAC of the raw body only) — legacy custom format only.
   * Signed requests are required unless OTA_WEBHOOK_ALLOW_UNSIGNED=true and the channel has no
   * webhook secret of its own.
   */
  private authenticateWebhook(
    channel: OtaChannel,
    headers: OtaWebhookHeaders,
    rawBody: Buffer | undefined,
    allowLegacySignature: boolean,
  ): WebhookSecurity {
    const signatures = this.parseWebhookSignatures(headers.signature);
    const legacySignatures = allowLegacySignature
      ? this.parseWebhookSignatures(headers.legacySignature)
      : [];
    const hasSignature = signatures.length > 0 || legacySignatures.length > 0;
    const secret = this.resolveWebhookSecret(channel);

    if (hasSignature && secret) {
      if (!rawBody?.length) {
        throw new BadRequestException(
          'Raw request body unavailable; cannot verify the webhook signature',
        );
      }
      if (signatures.length > 0) {
        const timestamp = this.assertFreshWebhookTimestamp(headers.timestamp);
        const expected = createHmac('sha256', secret)
          .update(`${timestamp}.`)
          .update(rawBody)
          .digest();
        if (!this.matchesAnySignature(signatures, expected)) {
          throw new UnauthorizedException('Invalid webhook signature');
        }
        return {
          hasSignature: true,
          verified: true,
          missingSignatureAccepted: false,
          scheme: 'hmac-sha256-timestamp',
          ...(headers.keys ? { keys: headers.keys } : {}),
        };
      }
      const expected = createHmac('sha256', secret).update(rawBody).digest();
      if (!this.matchesAnySignature(legacySignatures, expected)) {
        throw new UnauthorizedException('Invalid webhook signature');
      }
      return {
        hasSignature: true,
        verified: true,
        missingSignatureAccepted: false,
        scheme: 'legacy-body-hmac',
      };
    }
    // A channel with its own webhook secret always requires a signature: the
    // OTA_WEBHOOK_ALLOW_UNSIGNED escape hatch only covers channels without one.
    if (!this.allowUnsignedWebhooks() || this.channelWebhookSecret(channel)) {
      throw new UnauthorizedException(
        hasSignature
          ? 'Webhook secret is not configured for this channel'
          : 'Webhook signature is required',
      );
    }
    this.logger.warn(
      `Accepting unverified webhook for channel ${channel.id} (OTA_WEBHOOK_ALLOW_UNSIGNED=true)`,
    );
    return {
      hasSignature,
      verified: false,
      missingSignatureAccepted: true,
    };
  }

  /** The active Channex channel whose credentials.channexPropertyId is the webhook's property_id. */
  private async resolveChannexWebhookChannel(
    channexPropertyId?: string,
  ): Promise<OtaChannel> {
    if (!channexPropertyId)
      throw new BadRequestException('Channex webhook has no property_id');
    const channels = await this.otaChannelRepo.find({
      where: { type: 'channex', isActive: true },
      select: ['id', 'name', 'type', 'propertyId', 'credentials', 'isActive'],
    });
    const matches = channels.filter(
      (channel) => this.channexPropertyIdOf(channel) === channexPropertyId,
    );
    if (matches.length === 0)
      throw new BadRequestException('Integration not configured');
    if (matches.length > 1) {
      throw new BadRequestException(
        `Channex property ${channexPropertyId} is linked to several active channels`,
      );
    }
    return matches[0];
  }

  private async resolveWebhookChannel(
    channelId?: string,
    channelType?: string,
    externalRoomId?: string,
  ) {
    if (channelId) {
      const byId = await this.otaChannelRepo.findOne({
        where: { id: channelId, isActive: true },
      });
      if (!byId) throw new BadRequestException('Integration not configured');
      return byId;
    }
    if (!channelType)
      throw new BadRequestException('channelType required to resolve channel');

    const channels = await this.otaChannelRepo.find({
      where: { type: channelType, isActive: true },
      select: ['id', 'name', 'type', 'propertyId', 'credentials', 'isActive'],
    });
    if (channels.length === 0)
      throw new BadRequestException('Integration not configured');
    if (channels.length === 1) return channels[0];

    if (externalRoomId) {
      const mapping = await this.otaMappingRepo.findOne({
        where: { channelId: In(channels.map((c) => c.id)), externalRoomId },
        relations: ['channel'],
      });
      if (mapping?.channel?.isActive) return mapping.channel;
    }
    throw new BadRequestException(
      'Ambiguous webhook channel, include channelId in payload',
    );
  }

  // ===== HELPERS =====

  private generateChannexBookingCode(bookingId: string): string {
    return `CHX-${bookingId}`;
  }

  private channexPropertyIdOf(channel: OtaChannel): string {
    const credentials = channel.credentials as Credentials | undefined;
    return text(credentials?.channexPropertyId) ?? '';
  }

  private async findOrCreateGuest(
    manager: EntityManager,
    propertyId: string,
    customer?: { name?: string; email?: string; phone?: string },
  ): Promise<Guest> {
    const name = customer?.name?.trim() || 'Khách OTA';
    const email = customer?.email?.trim() || undefined;
    const phone = customer?.phone?.trim() || undefined;

    if (email) {
      const byEmail = await manager.findOne(Guest, {
        where: { email, propertyId },
      });
      if (byEmail) return byEmail;
    }
    if (phone) {
      const byPhone = await manager.findOne(Guest, {
        where: { phone, propertyId },
      });
      if (byPhone) return byPhone;
    }
    return manager.save(
      manager.create(Guest, { name, email, phone, propertyId }),
    );
  }

  /** OTA dates are calendar dates → instants at the property's check-in / check-out times. */
  private async resolveOtaStay(
    reservation: OtaReservation,
    propertyId: string,
  ) {
    const checkInKey = reservation.arrivalDate
      ? toDateKey(reservation.arrivalDate)
      : undefined;
    const checkOutKey = reservation.departureDate
      ? toDateKey(reservation.departureDate)
      : undefined;
    if (!checkInKey || !checkOutKey || checkOutKey <= checkInKey) {
      throw new BadRequestException(
        `Invalid stay dates from OTA: ${reservation.arrivalDate} → ${reservation.departureDate}`,
      );
    }
    const property = await this.dataSource.manager.findOne(Property, {
      where: { id: propertyId },
      select: ['id', 'checkInTime', 'checkOutTime'],
    });
    return stayFromDateKeys(checkInKey, checkOutKey, property);
  }

  /** External room types of the reservation → our room types through the channel mappings. */
  private async resolveRequestedRooms(
    channel: OtaChannel,
    reservation: OtaReservation,
  ): Promise<RequestedRoom[]> {
    const mappings = await this.otaMappingRepo.find({
      where: { channelId: channel.id },
      relations: ['roomType'],
    });
    const requested: { externalId?: string; amount?: number }[] = reservation
      .rooms.length
      ? reservation.rooms.map((room) => ({
          externalId: room.externalRoomId,
          amount: room.amount,
        }))
      : [{ externalId: undefined, amount: undefined }];

    return requested.map(({ externalId, amount }) => {
      const mapping = externalId
        ? mappings.find((m) => m.externalRoomId === externalId)
        : mappings.length === 1
          ? mappings[0]
          : undefined;
      return {
        roomTypeId: mapping?.roomTypeId,
        label:
          mapping?.roomType?.name ||
          (externalId
            ? `unmapped room type ${externalId}`
            : 'unknown room type'),
        amount,
      };
    });
  }

  /** Nightly price of one requested room: its own amount, else an even share of the total. */
  private requestedNightly(
    booking: Pick<Booking, 'checkIn' | 'checkOut'>,
    request: RequestedRoom,
    requestCount: number,
    totalAmount: number,
  ): number {
    const roomTotal = request.amount ?? totalAmount / requestCount;
    return round2(roomTotal / countNights(booking.checkIn, booking.checkOut));
  }

  /**
   * Places each requested room in a free room of its type (shared availability rules), skipping
   * rooms the booking already holds. Requests that can't be placed come back as unassigned rooms
   * that keep their nightly price, so the room charge still covers what the OTA sold.
   */
  private async allocateOtaRooms(
    manager: EntityManager,
    booking: Booking,
    requests: Array<{ request: RequestedRoom; nightly: number }>,
  ): Promise<{ assigned: number; unassigned: UnassignedRoom[] }> {
    const unassigned: UnassignedRoom[] = [];
    let assigned = 0;
    for (const { request, nightly } of requests) {
      const room = request.roomTypeId
        ? await this.pickRoomForBooking(manager, booking, request.roomTypeId)
        : undefined;
      if (!room) {
        unassigned.push({
          roomTypeId: request.roomTypeId,
          label: request.label,
          nightly,
        });
        continue;
      }
      await manager.save(
        manager.create(BookingRoom, {
          bookingId: booking.id,
          roomId: room.id,
          priceAtBooking: nightly,
        }),
      );
      assigned++;
    }
    return { assigned, unassigned };
  }

  /**
   * One ordered lock over `roomIds` and every room of the requested types (the later
   * pickFreeRooms calls re-lock a subset), so concurrent OTA imports can't deadlock.
   */
  private async lockRoomsForAllocation(
    manager: EntityManager,
    propertyId: string,
    requested: RequestedRoom[],
    roomIds: string[] = [],
  ) {
    const typeIds = [
      ...new Set(
        requested
          .map((request) => request.roomTypeId)
          .filter((id): id is string => !!id),
      ),
    ];
    const typeRoomIds = typeIds.length
      ? (
          await manager.find(Room, {
            where: { roomTypeId: In(typeIds) },
            select: ['id'],
          })
        ).map((room) => room.id)
      : [];
    return lockPropertyRooms(manager, propertyId, {
      roomIds: [...new Set([...roomIds, ...typeRoomIds])],
    });
  }

  /** A free room of the type for the booking's stay that the booking doesn't hold yet. */
  private async pickRoomForBooking(
    manager: EntityManager,
    booking: Booking,
    roomTypeId: string,
  ) {
    const held = new Set(
      (
        await manager.find(BookingRoom, {
          where: { bookingId: booking.id },
          select: ['id', 'roomId'],
        })
      ).map((room) => room.roomId),
    );
    // Rooms saved earlier in this transaction already count as busy for the next pick.
    const free = await pickFreeRooms(
      manager,
      booking.propertyId,
      roomTypeId,
      booking.checkIn,
      booking.checkOut,
      { count: held.size + 1, excludeBookingId: booking.id },
    );
    return free.find((room) => !held.has(room.id));
  }

  private overbookingSummary(
    unassigned: string[],
    conflicting: string[],
  ): string {
    return [
      ...(unassigned.length
        ? [`no free room for ${unassigned.join(', ')}`]
        : []),
      ...(conflicting.length
        ? [`room(s) ${conflicting.join(', ')} double-booked`]
        : []),
    ].join('; ');
  }

  // ===== CHANNEX BOOKING IMPORT =====

  /**
   * Upserts a Channex booking / booking revision into our bookings (idempotent through the
   * CHX-<channex booking id> code): new → create, modified → update (or create), cancelled → cancel.
   */
  async importChannexBooking(
    channel: OtaChannel,
    booking: ChannexBooking,
  ): Promise<ChannexSyncResult> {
    const reservation = mapChannexBooking(booking);
    const expectedProperty = this.channexPropertyIdOf(channel);
    if (
      expectedProperty &&
      reservation.channexPropertyId &&
      reservation.channexPropertyId !== expectedProperty
    ) {
      throw new BadRequestException(
        `Channex booking ${reservation.externalId} belongs to another Channex property`,
      );
    }
    const bookingCode = this.generateChannexBookingCode(reservation.externalId);

    if (reservation.status === 'cancelled')
      return this.cancelOtaBooking(channel, bookingCode);
    if (reservation.status === 'new')
      return this.createOtaBooking(channel, reservation, bookingCode);
    return this.modifyOtaBooking(channel, reservation, bookingCode);
  }

  private async createOtaBooking(
    channel: OtaChannel,
    reservation: OtaReservation,
    bookingCode: string,
  ): Promise<ChannexSyncResult> {
    const stay = await this.resolveOtaStay(reservation, channel.propertyId);
    const requested = await this.resolveRequestedRooms(channel, reservation);
    const totalAmount = reservation.amount ?? 0;

    try {
      return await this.dataSource.transaction(async (manager) => {
        const guest = await this.findOrCreateGuest(
          manager,
          channel.propertyId,
          reservation.customer,
        );
        // Idempotency: the unique bookingCode index rejects a replayed reservation.
        const booking = await manager.save(
          manager.create(Booking, {
            bookingCode,
            checkIn: stay.checkIn,
            checkOut: stay.checkOut,
            status: BookingStatus.CONFIRMED,
            source: reservation.source,
            totalAmount,
            paidAmount: 0,
            remainingAmount: totalAmount,
            adults: reservation.adults || 1,
            children: reservation.children ?? 0,
            infants: reservation.infants ?? 0,
            notes: reservation.notes,
            guestId: guest.id,
            propertyId: channel.propertyId,
          }),
        );

        await this.lockRoomsForAllocation(
          manager,
          channel.propertyId,
          requested,
        );
        const { unassigned: unplaced } = await this.allocateOtaRooms(
          manager,
          booking,
          requested.map((request) => ({
            request,
            nightly: this.requestedNightly(
              booking,
              request,
              requested.length,
              totalAmount,
            ),
          })),
        );
        const unassigned = unplaced.map((room) => room.label);
        if (unassigned.length > 0) {
          booking.unassignedRooms = unplaced;
          booking.notes = appendNoteOnce(
            booking.notes,
            'OVERBOOKING',
            this.overbookingSummary(unassigned, []),
          );
          await manager.save(Booking, booking);
          this.logger.warn(
            `OTA booking ${bookingCode} saved WITHOUT a room for: ${unassigned.join(', ')}`,
          );
        } else {
          this.logger.log(`Created booking ${bookingCode} from Channex`);
        }
        return {
          success: true,
          action: 'created',
          bookingId: booking.id,
          overbooked: unassigned.length > 0,
          ...(unassigned.length ? { unassignedRoomTypes: unassigned } : {}),
        };
      });
    } catch (error) {
      if (isUniqueViolation(error, BOOKING_CODE_INDEX)) {
        this.logger.log(
          `Booking ${bookingCode} already exists — skipping creation`,
        );
        return { success: true, action: 'already_exists' };
      }
      throw error;
    }
  }

  private async modifyOtaBooking(
    channel: OtaChannel,
    reservation: OtaReservation,
    bookingCode: string,
  ): Promise<ChannexSyncResult> {
    const existing = await this.dataSource.manager.findOne(Booking, {
      where: { bookingCode, propertyId: channel.propertyId },
      select: ['id'],
    });
    if (!existing)
      return this.createOtaBooking(channel, reservation, bookingCode);

    const stay = await this.resolveOtaStay(reservation, channel.propertyId);
    const requested = await this.resolveRequestedRooms(channel, reservation);
    const totalAmount = reservation.amount;

    return this.dataSource.transaction(async (manager) => {
      const booking = await manager
        .createQueryBuilder(Booking, 'booking')
        .setLock('pessimistic_write')
        .where('booking.id = :id', { id: existing.id })
        .getOne();
      if (!booking)
        return {
          success: true,
          action: 'ignored',
          reason: 'booking disappeared',
        };
      if (
        ![
          BookingStatus.PENDING,
          BookingStatus.CONFIRMED,
          BookingStatus.CHECKED_IN,
        ].includes(booking.status)
      ) {
        return {
          success: true,
          action: 'ignored',
          reason: `booking is ${booking.status}`,
        };
      }

      booking.checkIn = stay.checkIn;
      booking.checkOut = stay.checkOut;
      if (reservation.adults) booking.adults = reservation.adults;
      if (reservation.children !== undefined)
        booking.children = reservation.children;
      if (reservation.infants !== undefined)
        booking.infants = reservation.infants;
      await manager.save(Booking, booking);

      const { conflicting, unassigned, released, mismatched } =
        await this.reconcileOtaRooms(manager, booking, requested, totalAmount);

      if (conflicting.length || unassigned.length) {
        booking.notes = appendNoteOnce(
          booking.notes,
          'OVERBOOKING',
          this.overbookingSummary(unassigned, conflicting),
        );
        this.logger.warn(
          `OTA modification of ${bookingCode} overbooks: ${[...unassigned, ...conflicting].join(', ')}`,
        );
      }
      if (released.length) {
        const inHouse = booking.status === BookingStatus.CHECKED_IN;
        booking.notes = appendNoteOnce(
          booking.notes,
          'OTA',
          `room(s) ${released.join(', ')} no longer in the reservation${inHouse ? ' (guest in house: kept, check the bill)' : ': released'}`,
        );
      }
      for (const note of mismatched) {
        booking.notes = appendNoteOnce(booking.notes, 'OTA', note);
      }
      await manager.save(Booking, booking);

      const roomCharge = await computeRoomCharge(manager, booking);
      await applyBookingTotals(manager, booking.id, roomCharge);

      this.logger.log(`Updated booking ${bookingCode} from Channex`);
      return {
        success: true,
        action: 'updated',
        bookingId: booking.id,
        overbooked: conflicting.length > 0 || unassigned.length > 0,
        ...(unassigned.length ? { unassignedRoomTypes: unassigned } : {}),
        ...(conflicting.length ? { conflictingRooms: conflicting } : {}),
      };
    });
  }

  /**
   * Brings the booking's rooms in line with what the OTA now sells, for the (possibly new) stay,
   * without undoing what staff decided:
   *  - each requested room keeps a current room of its type (a free one first), then any leftover
   *    current room whatever its type (an upgrade or a re-assignment by staff stays; a type the OTA
   *    changed is only flagged in the notes),
   *  - a kept room that clashes with another booking moves to a free room of its own type (else of
   *    the requested type) when there is one, not for in-house guests; otherwise it stays and is
   *    reported as conflicting,
   *  - requests left over get a free room of their type or become unassigned rooms,
   *  - only a lower room count releases rooms, and never an in-house guest's.
   * Prices follow the OTA amounts; without one, kept rooms keep their price and the others reuse
   * the booking's current nightly prices.
   */
  private async reconcileOtaRooms(
    manager: EntityManager,
    booking: Booking,
    requested: RequestedRoom[],
    totalAmount: number | undefined,
  ): Promise<{
    conflicting: string[];
    unassigned: string[];
    released: string[];
    mismatched: string[];
  }> {
    const inHouse = booking.status === BookingStatus.CHECKED_IN;
    const current = await manager.find(BookingRoom, {
      where: { bookingId: booking.id },
      order: { createdAt: 'ASC' },
    });
    const currentIds = current.map((room) => room.roomId);

    const locked = await this.lockRoomsForAllocation(
      manager,
      booking.propertyId,
      requested,
      currentIds,
    );
    const roomById = new Map(locked.map((room) => [room.id, room]));
    const busy = await findBusyRoomIds(
      manager,
      currentIds,
      booking.checkIn,
      booking.checkOut,
      booking.id,
    );

    // Prices: the OTA amounts, else the booking's current nightly prices.
    const hasAmount = totalAmount !== undefined && totalAmount > 0;
    const previousUnassigned = [...(booking.unassignedRooms ?? [])];
    const known = [
      ...current.map((room) => Number(room.priceAtBooking || 0)),
      ...previousUnassigned.map((room) => Number(room.nightly || 0)),
    ].filter((nightly) => nightly > 0);
    const fallbackNightly = known.length
      ? round2(known.reduce((sum, nightly) => sum + nightly, 0) / known.length)
      : this.requestedNightly(
          booking,
          { label: '' },
          requested.length,
          Number(booking.totalAmount || 0),
        );
    const nightlyOf = (request: RequestedRoom) => {
      if (hasAmount || request.amount !== undefined)
        return this.requestedNightly(
          booking,
          request,
          requested.length,
          totalAmount ?? 0,
        );
      const index = previousUnassigned.findIndex(
        (room) => room.roomTypeId === request.roomTypeId,
      );
      return index >= 0
        ? round2(Number(previousUnassigned.splice(index, 1)[0].nightly || 0))
        : fallbackNightly;
    };
    const typeOf = (room: BookingRoom) => roomById.get(room.roomId)?.roomTypeId;
    const label = (roomId: string) =>
      roomById.get(roomId)?.roomNumber ?? roomId;

    // 1. Same type first (free rooms first), 2. then any leftover room.
    const unmatched = [...current];
    const take = (predicate: (room: BookingRoom) => boolean) => {
      const index = unmatched.findIndex(predicate);
      return index < 0 ? undefined : unmatched.splice(index, 1)[0];
    };
    const kept: Array<{ bookingRoom: BookingRoom; request: RequestedRoom }> =
      [];
    const waiting: RequestedRoom[] = [];
    for (const request of requested) {
      const match = request.roomTypeId
        ? (take(
            (room) =>
              typeOf(room) === request.roomTypeId && !busy.has(room.roomId),
          ) ?? take((room) => typeOf(room) === request.roomTypeId))
        : undefined;
      if (match) kept.push({ bookingRoom: match, request });
      else waiting.push(request);
    }
    const toPlace: RequestedRoom[] = [];
    const mismatched: string[] = [];
    for (const request of waiting) {
      const match = take((room) => !busy.has(room.roomId)) ?? take(() => true);
      if (!match) {
        toPlace.push(request);
        continue;
      }
      kept.push({ bookingRoom: match, request });
      if (request.roomTypeId && typeOf(match) !== request.roomTypeId) {
        mismatched.push(
          `the OTA now sells ${request.label}; room ${label(match.roomId)} is kept — move the guest if needed`,
        );
      }
    }

    // 3. A lower room count releases the leftover rooms (an in-house guest keeps them)
    const released = unmatched.map((room) => label(room.roomId));
    if (!inHouse && unmatched.length > 0) {
      await manager.delete(BookingRoom, {
        id: In(unmatched.map((room) => room.id)),
      });
    }

    // 4. Kept rooms: new price, and off a clashing room when another one is free
    const conflicting: string[] = [];
    for (const { bookingRoom, request } of kept) {
      if (hasAmount || request.amount !== undefined)
        bookingRoom.priceAtBooking = nightlyOf(request);
      if (busy.has(bookingRoom.roomId)) {
        let alternative: { id: string } | undefined;
        if (!inHouse) {
          for (const roomTypeId of [typeOf(bookingRoom), request.roomTypeId]) {
            if (!roomTypeId || alternative) continue;
            alternative = await this.pickRoomForBooking(
              manager,
              booking,
              roomTypeId,
            );
          }
        }
        if (alternative) bookingRoom.roomId = alternative.id;
        else conflicting.push(label(bookingRoom.roomId));
      }
      await manager.save(BookingRoom, bookingRoom);
    }

    // 5. Requests still without a room
    const { unassigned } = await this.allocateOtaRooms(
      manager,
      booking,
      toPlace.map((request) => ({ request, nightly: nightlyOf(request) })),
    );
    booking.unassignedRooms = unassigned;
    return {
      conflicting,
      unassigned: unassigned.map((room) => room.label),
      released,
      mismatched,
    };
  }

  private async cancelOtaBooking(
    channel: OtaChannel,
    bookingCode: string,
  ): Promise<ChannexSyncResult> {
    return this.dataSource.transaction(async (manager) => {
      const booking = await manager
        .createQueryBuilder(Booking, 'booking')
        .setLock('pessimistic_write')
        .where('booking.bookingCode = :bookingCode', { bookingCode })
        .andWhere('booking.propertyId = :propertyId', {
          propertyId: channel.propertyId,
        })
        .getOne();
      if (!booking) return { success: true, action: 'not_found' };
      if (booking.status === BookingStatus.CANCELLED)
        return { success: true, action: 'already_cancelled' };
      if (!CANCELLABLE_BOOKING_STATUSES.includes(booking.status)) {
        this.logger.warn(
          `OTA cancellation of ${bookingCode} ignored: booking is ${booking.status}`,
        );
        return {
          success: true,
          action: 'cancel_ignored',
          reason: `booking is ${booking.status}`,
        };
      }
      applyBookingCancellation(booking, 'Hủy từ kênh OTA (Channex)');
      await manager.save(Booking, booking);
      this.logger.log(`Cancelled booking ${bookingCode} from Channex webhook`);
      return { success: true, action: 'cancelled', bookingId: booking.id };
    });
  }

  // ===== PROCESS WEBHOOK (entry point) =====

  /** Acks a revision; a failed ack never fails the import (Channex re-sends unacked revisions). */
  private async ackChannexRevision(
    channel: OtaChannel,
    revisionId?: string,
  ): Promise<RevisionAck | undefined> {
    if (!revisionId) return undefined;
    try {
      await this.channexService.ackBookingRevision(channel, revisionId);
      return { revisionId, acknowledged: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to acknowledge Channex revision ${revisionId} for channel ${channel.id}: ${message}`,
      );
      return { revisionId, acknowledged: false, error: message };
    }
  }

  /** send_data=false webhooks carry no ids: import + ack the property's unacknowledged revisions. */
  private async importChannexRevisionFeed(channel: OtaChannel) {
    const revisions =
      await this.channexService.pullBookingRevisionFeed(channel);
    let imported = 0;
    let failed = 0;
    let acknowledged = 0;
    const overbooked: string[] = [];
    for (const revision of revisions) {
      const externalId = String(revision.booking_id || revision.id);
      try {
        const result = await this.importChannexBooking(channel, revision);
        imported++;
        if (result.overbooked) overbooked.push(externalId);
        const ack = await this.ackChannexRevision(channel, text(revision.id));
        if (ack?.acknowledged) acknowledged++;
      } catch (error: unknown) {
        failed++;
        this.logger.warn(
          `Failed to import Channex revision ${revision.id} (booking ${externalId}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return {
      total: revisions.length,
      imported,
      failed,
      acknowledged,
      overbooked,
    };
  }

  /**
   * Channex webhook: `{ event, payload: { booking_id, property_id, revision_id }, property_id }`.
   * The channel is the one linked to the Channex property; booking events fetch the booking from
   * the API (webhooks never carry the booking itself), import it and ack the revision.
   */
  private async processChannexWebhook(
    body: ChannexWebhookBody,
    headers: OtaWebhookHeaders,
    rawBody?: Buffer,
  ) {
    const payload =
      body.payload && typeof body.payload === 'object' ? body.payload : {};
    this.logger.log(`Received Channex webhook event: ${body.event}`);

    const channel = await this.resolveChannexWebhookChannel(
      text(body.property_id) ?? text(payload.property_id),
    );
    const security = this.authenticateWebhook(channel, headers, rawBody, false);

    if (!CHANNEX_BOOKING_EVENTS.has(body.event)) {
      return { success: true, message: `Event ${body.event} acknowledged` };
    }

    const bookingId = text(payload.booking_id);
    const revisionId = text(payload.revision_id);
    const syncLog = await this.syncLogRepo.save(
      this.syncLogRepo.create({
        channelId: channel.id,
        action: `WEBHOOK_${body.event.toUpperCase()}`,
        direction: SyncDirection.PULL,
        status: SyncStatus.PENDING,
        details: { event: body.event, bookingId, revisionId, security },
      }),
    );

    const startTime = Date.now();
    try {
      if (!bookingId && !revisionId) {
        const feed = await this.importChannexRevisionFeed(channel);
        syncLog.status =
          feed.failed > 0 ? SyncStatus.FAILED : SyncStatus.SUCCESS;
        syncLog.duration = Date.now() - startTime;
        syncLog.details = { ...syncLog.details, source: 'revision_feed', feed };
        await this.syncLogRepo.save(syncLog);
        return { success: true, action: 'feed_processed', ...feed };
      }

      // Latest state of the booking (robust to out-of-order webhooks), else the notified revision
      const booking = bookingId
        ? await this.channexService.getBooking(channel, bookingId)
        : await this.channexService.getBookingRevision(
            channel,
            revisionId as string,
          );
      const result = await this.importChannexBooking(channel, booking);
      const ack = await this.ackChannexRevision(
        channel,
        revisionId ?? mapChannexBooking(booking).revisionId,
      );

      syncLog.status = SyncStatus.SUCCESS;
      syncLog.duration = Date.now() - startTime;
      syncLog.details = { ...syncLog.details, result, ack };
      await this.syncLogRepo.save(syncLog);
      return {
        success: true,
        action: result.action,
        overbooked: result.overbooked ?? false,
        acknowledged: ack?.acknowledged ?? false,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      syncLog.status = SyncStatus.FAILED;
      syncLog.details = { ...syncLog.details, error: message };
      syncLog.duration = Date.now() - startTime;
      await this.syncLogRepo.save(syncLog);
      throw new BadRequestException(message);
    }
  }

  async processWebhook(
    body: unknown,
    headers: OtaWebhookHeaders = {},
    rawBody?: Buffer,
  ) {
    const envelope = (body ?? {}) as Partial<ChannexWebhookBody>;
    // Channex native format: has an `event` (payload is omitted when send_data=false)
    if (typeof envelope.event === 'string' && envelope.event) {
      return this.processChannexWebhook(
        envelope as ChannexWebhookBody,
        headers,
        rawBody,
      );
    }

    // Legacy custom format: { channelType, reservationId, externalRoomId, status }
    const payload = body as OtaWebhookDto;
    if (!payload?.channelType || !payload?.reservationId) {
      throw new BadRequestException('Invalid webhook payload format');
    }

    this.logger.log(
      `Received legacy webhook from ${payload.channelType} for ${payload.reservationId}`,
    );
    const channel = await this.resolveWebhookChannel(
      payload.channelId,
      payload.channelType,
      payload.externalRoomId,
    );
    const security = this.authenticateWebhook(channel, headers, rawBody, true);

    const syncLog = await this.syncLogRepo.save(
      this.syncLogRepo.create({
        channelId: channel.id,
        action: `WEBHOOK_${payload.status}`,
        direction: SyncDirection.PULL,
        status: SyncStatus.PENDING,
        details: { payload, security },
      }),
    );
    const startTime = Date.now();
    try {
      const mapping = await this.otaMappingRepo.findOne({
        where: {
          channelId: channel.id,
          externalRoomId: payload.externalRoomId,
        },
        relations: ['roomType'],
      });
      if (!mapping)
        throw new Error(
          `Room mapping not found for externalRoomId: ${payload.externalRoomId}`,
        );
      this.logger.log(
        `Processed mapping: internal RoomType ${mapping.roomType.name}`,
      );
      syncLog.status = SyncStatus.SUCCESS;
      syncLog.duration = Date.now() - startTime;
      await this.syncLogRepo.save(syncLog);
      return { success: true, message: 'Webhook processed' };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      syncLog.status = SyncStatus.FAILED;
      syncLog.details = { ...syncLog.details, error: message };
      syncLog.duration = Date.now() - startTime;
      await this.syncLogRepo.save(syncLog);
      throw new BadRequestException(message);
    }
  }

  // ===== PUSH ARI =====

  /**
   * Per-night availability (sellable rooms − distinct booked rooms) for each mapped room type,
   * with consecutive equal nights compressed into date ranges (`POST /availability` values), plus
   * the room type's base price for mappings that carry a Channex rate plan (`POST /restrictions`).
   * The channel-level rate plan id is only used when there is a single mapped room type, since a
   * Channex rate plan belongs to exactly one room type.
   */
  async buildAriValues(
    channel: OtaChannel,
    mappings: OtaMapping[],
    options: {
      channexPropertyId: string;
      channexRatePlanId?: string;
      fromKey: string;
      toKey: string;
    },
  ): Promise<{
    availability: ChannexAvailabilityValue[];
    restrictions: ChannexRestrictionValue[];
    /** Room types whose rate was not pushed, with the reason */
    ratesSkipped: string[];
  }> {
    const manager = this.dataSource.manager;
    const availability: ChannexAvailabilityValue[] = [];
    const restrictions: ChannexRestrictionValue[] = [];
    const ratesSkipped: string[] = [];
    const mapped = mappings.filter((mapping) => mapping.externalRoomId);
    const fallbackRatePlanId =
      mapped.length === 1 ? text(options.channexRatePlanId) : undefined;

    const pending = await this.countUnassignedByNight(
      manager,
      channel.propertyId,
      options.fromKey,
      options.toKey,
    );

    for (const mapping of mapped) {
      const externalRoomId = mapping.externalRoomId as string;
      const roomType = await this.roomTypeRepo.findOne({
        where: { id: mapping.roomTypeId, propertyId: channel.propertyId },
      });
      if (!roomType) continue;

      // A room type switched off locally is closed on the OTAs: 0 availability, no rate.
      const active = roomType.isActive !== false;
      const rooms = active
        ? await manager.find(Room, {
            where: { roomTypeId: roomType.id },
            select: ['id', 'status'],
          })
        : [];
      const sellable = rooms.filter(
        (room) => !OUT_OF_SERVICE_ROOM_STATUSES.includes(room.status),
      );
      const booked = await countBookedRoomsByNight(
        manager,
        sellable.map((room) => room.id),
        options.fromKey,
        options.toKey,
      );

      const base = {
        property_id: options.channexPropertyId,
        room_type_id: externalRoomId,
      };
      let rangeStart = options.fromKey;
      let rangeValue: number | undefined;
      const nights = diffDateKeys(options.fromKey, options.toKey);
      for (let i = 0; i <= nights; i++) {
        const key = addDaysToKey(options.fromKey, i);
        const free = Math.max(
          0,
          sellable.length -
            (booked.get(key) ?? 0) -
            (pending.get(roomType.id)?.get(key) ?? 0),
        );
        if (rangeValue === undefined) {
          rangeValue = free;
        } else if (free !== rangeValue) {
          availability.push({
            ...base,
            date_from: rangeStart,
            date_to: addDaysToKey(key, -1),
            availability: rangeValue,
          });
          rangeStart = key;
          rangeValue = free;
        }
      }
      if (rangeValue !== undefined) {
        availability.push({
          ...base,
          date_from: rangeStart,
          date_to: options.toKey,
          availability: rangeValue,
        });
      }

      const label = roomType.name || externalRoomId;
      const ratePlanId = text(mapping.externalRateId) ?? fallbackRatePlanId;
      const basePrice = Number(roomType.basePrice);
      if (!active) {
        ratesSkipped.push(`${label}: room type is inactive (availability 0)`);
      } else if (!ratePlanId) {
        ratesSkipped.push(`${label}: no rate plan id on the mapping`);
      } else if (!Number.isFinite(basePrice) || basePrice <= 0) {
        ratesSkipped.push(`${label}: base price must be greater than 0`);
      } else {
        restrictions.push({
          property_id: options.channexPropertyId,
          rate_plan_id: ratePlanId,
          date_from: options.fromKey,
          date_to: options.toKey,
          rate: basePrice.toFixed(2),
        });
      }
    }
    return { availability, restrictions, ratesSkipped };
  }

  /**
   * roomTypeId → (Vietnam night → rooms sold but not placed yet) within [fromKey, toKey]: they
   * still need a room, so they are not offered again.
   */
  private async countUnassignedByNight(
    manager: EntityManager,
    propertyId: string,
    fromKey: string,
    toKey: string,
  ): Promise<Map<string, Map<string, number>>> {
    const bookings = await manager.find(Booking, {
      where: {
        propertyId,
        status: Not(In(NON_BLOCKING_BOOKING_STATUSES)),
        checkIn: LessThan(startOfVnDay(addDaysToKey(toKey, 1))),
        checkOut: MoreThan(startOfVnDay(fromKey)),
        unassignedRooms: Raw((alias) => `jsonb_array_length(${alias}) > 0`),
      },
      select: ['id', 'checkIn', 'checkOut', 'unassignedRooms'],
    });
    const result = new Map<string, Map<string, number>>();
    for (const booking of bookings) {
      const typed = (booking.unassignedRooms ?? []).filter(
        (room): room is UnassignedRoom & { roomTypeId: string } =>
          !!room.roomTypeId,
      );
      if (typed.length === 0) continue;
      const firstNight = toVnDateKey(booking.checkIn);
      const nights = countNights(booking.checkIn, booking.checkOut);
      for (const room of typed) {
        const perNight =
          result.get(room.roomTypeId) ?? new Map<string, number>();
        result.set(room.roomTypeId, perNight);
        for (let i = 0; i < nights; i++) {
          const key = addDaysToKey(firstNight, i);
          if (key >= fromKey && key <= toKey)
            perNight.set(key, (perNight.get(key) ?? 0) + 1);
        }
      }
    }
    return result;
  }

  async pushChannelARI(
    channelId: string,
    body: PushAriBodyDto,
    actor: UserPayload,
  ) {
    const channel = await this.getChannelForActor(channelId, actor);
    if (channel.type !== 'channex') {
      throw new BadRequestException(
        'Push ARI is only supported for Channex channels',
      );
    }

    const mappings = await this.otaMappingRepo.find({ where: { channelId } });
    if (mappings.length === 0) {
      throw new BadRequestException(
        'No room mappings configured for this channel. Please add mappings first.',
      );
    }

    const credentials = channel.credentials as Credentials | undefined;
    // Always push to the Channex property stored on the channel: a body value may only repeat
    // it, never redirect the push to another (possibly another hotel's) Channex property.
    const channexPropertyId = this.channexPropertyIdOf(channel);
    const channexRatePlanId =
      text(body.channexRatePlanId) ?? text(credentials?.channexRatePlanId);
    if (!channexPropertyId) {
      throw new BadRequestException(
        'Set the Channex property id on this channel before pushing ARI',
      );
    }
    const requestedPropertyId = text(body.channexPropertyId);
    if (requestedPropertyId && requestedPropertyId !== channexPropertyId) {
      throw new BadRequestException(
        "channexPropertyId does not match this channel's Channex property",
      );
    }

    // Channex rejects past dates: the window never starts before today (Vietnam time)
    const today = vnToday();
    const requestedFrom = body.dateFrom ? toDateKey(body.dateFrom) : today;
    if (!requestedFrom)
      throw new BadRequestException('dateFrom is not a valid date');
    const fromKey = requestedFrom < today ? today : requestedFrom;
    const toKey = body.dateTo
      ? toDateKey(body.dateTo)
      : addDaysToKey(fromKey, DEFAULT_ARI_DAYS);
    if (!toKey) throw new BadRequestException('dateTo is not a valid date');
    if (toKey < requestedFrom)
      throw new BadRequestException('dateTo must not be before dateFrom');
    if (toKey < fromKey) {
      throw new BadRequestException(
        'ARI range is entirely in the past; Channex only accepts today or later',
      );
    }
    if (diffDateKeys(fromKey, toKey) > MAX_ARI_DAYS) {
      throw new BadRequestException(
        `ARI range cannot exceed ${MAX_ARI_DAYS} days`,
      );
    }

    const { availability, restrictions, ratesSkipped } =
      await this.buildAriValues(channel, mappings, {
        channexPropertyId,
        channexRatePlanId,
        fromKey,
        toKey,
      });
    if (availability.length === 0) {
      throw new BadRequestException(
        'No mappings with externalRoomId found. Set externalRoomId on mappings first.',
      );
    }

    const window = { dateFrom: fromKey, dateTo: toKey, triggeredBy: actor.id };
    const availabilityResult = await this.channexService.pushAvailability(
      channel,
      availability,
      {
        ...window,
        rates:
          restrictions.length > 0
            ? `pushed separately for ${restrictions.length} rate plan(s)`
            : `not pushed: ${ratesSkipped.join('; ') || 'no rate plan id'}`,
      },
    );
    const ratesResult =
      restrictions.length > 0
        ? await this.channexService.pushRestrictions(channel, restrictions, {
            ...window,
            ...(ratesSkipped.length ? { ratesSkipped } : {}),
          })
        : undefined;

    return {
      success: availabilityResult.success && (ratesResult?.success ?? true),
      dateFrom: fromKey,
      dateTo: toKey,
      availability: availabilityResult,
      rates: ratesResult
        ? { pushed: true, ...ratesResult }
        : { pushed: false, success: false, values: 0 },
      ...(ratesSkipped.length ? { ratesSkipped } : {}),
    };
  }

  // ===== PULL & SYNC RESERVATIONS =====

  /** Pulls the Channex property's bookings (stays not yet over) and upserts them. */
  async pullAndSyncReservations(channelId: string, actor: UserPayload) {
    const channel = await this.getChannelForActor(channelId, actor);

    if (channel.type !== 'channex') {
      throw new BadRequestException(
        'Pull reservations is only supported for Channex channels',
      );
    }

    const departureFrom = vnToday();
    const syncLog = await this.syncLogRepo.save(
      this.syncLogRepo.create({
        channelId: channel.id,
        action: 'PULL_RESERVATIONS',
        direction: SyncDirection.PULL,
        status: SyncStatus.PENDING,
        details: { triggeredBy: actor.id, departureFrom },
      }),
    );

    const startTime = Date.now();
    try {
      const reservations = await this.channexService.pullBookings(channel, {
        'filter[departure_date][gte]': departureFrom,
      });
      let created = 0;
      let updated = 0;
      let ignored = 0;
      let failed = 0;
      const overbooked: string[] = [];

      for (const booking of reservations) {
        const externalId = String(booking.booking_id || booking.id);
        try {
          const result = await this.importChannexBooking(channel, booking);
          if (result.action === 'created') created++;
          else if (result.action === 'updated') updated++;
          else ignored++;
          if (result.overbooked) overbooked.push(externalId);
        } catch (e) {
          this.logger.warn(
            `Failed to process reservation ${externalId}: ${e instanceof Error ? e.message : String(e)}`,
          );
          failed++;
        }
      }

      // Every reservation failed → the pull failed (and the channel was not synced).
      // Some failed → still a sync, with `failed` recorded in the log.
      const allFailed = failed > 0 && created + updated + ignored === 0;
      syncLog.status = allFailed ? SyncStatus.FAILED : SyncStatus.SUCCESS;
      syncLog.duration = Date.now() - startTime;
      syncLog.details = {
        ...syncLog.details,
        total: reservations.length,
        created,
        updated,
        ignored,
        failed,
        overbooked,
      };
      await this.syncLogRepo.save(syncLog);
      const lastSyncAt = allFailed ? channel.lastSyncAt : new Date();
      if (!allFailed)
        await this.otaChannelRepo.update(channel.id, { lastSyncAt });

      return {
        success: !allFailed,
        total: reservations.length,
        created,
        updated,
        ignored,
        failed,
        overbooked,
        lastSyncAt,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      syncLog.status = SyncStatus.FAILED;
      syncLog.details = { ...syncLog.details, error: message };
      syncLog.duration = Date.now() - startTime;
      await this.syncLogRepo.save(syncLog);
      throw error;
    }
  }

  // ===== OTA CHANNELS CRUD =====

  /** Raw channel (with secrets) for internal use, after the property access check. */
  private async getChannelForActor(
    id: string,
    actor?: UserPayload,
  ): Promise<OtaChannel> {
    const channel = await this.otaChannelRepo.findOne({
      where: { id },
      relations: ['otaMappings', 'otaMappings.roomType'],
    });
    if (!channel) throw new NotFoundException('OTA Channel not found');
    this.assertPropertyAccess(channel.propertyId, actor);
    return channel;
  }

  async findAllChannels(propertyId: string, actor?: UserPayload) {
    this.assertPropertyAccess(propertyId, actor);
    const channels = await this.otaChannelRepo.find({
      where: { propertyId },
      relations: ['otaMappings', 'otaMappings.roomType'],
      order: { createdAt: 'DESC' },
    });
    return channels.map((channel) => this.toPublicChannel(channel));
  }

  async findChannelById(id: string, actor?: UserPayload) {
    return this.toPublicChannel(await this.getChannelForActor(id, actor));
  }

  /**
   * Channex webhooks are routed by property_id, so one Channex property may be linked to only one
   * active channel (otherwise every webhook for it is rejected as ambiguous).
   */
  private async assertChannexPropertyUnclaimed(
    candidate: Pick<OtaChannel, 'type' | 'isActive' | 'credentials'> & {
      id?: string;
      propertyId: string;
    },
  ): Promise<void> {
    if (candidate.type !== 'channex' || !candidate.isActive) return;
    const channexPropertyId = this.channexPropertyIdOf(candidate as OtaChannel);
    if (!channexPropertyId) return;
    const active = await this.otaChannelRepo.find({
      where: { type: 'channex', isActive: true },
      select: ['id', 'name', 'propertyId', 'credentials'],
    });
    const clash = active.find(
      (channel) =>
        channel.id !== candidate.id &&
        this.channexPropertyIdOf(channel) === channexPropertyId,
    );
    if (!clash) return;
    // Only name the other channel when it belongs to the same hotel
    const which =
      clash.propertyId === candidate.propertyId
        ? `channel "${clash.name}"`
        : 'another active channel';
    throw new BadRequestException(
      `Channex property ${channexPropertyId} is already linked to ${which}. Deactivate it first.`,
    );
  }

  async createChannel(dto: CreateOtaChannelDto, actor?: UserPayload) {
    this.assertPropertyAccess(dto.propertyId, actor);
    const channel = this.otaChannelRepo.create({
      ...dto,
      credentials: this.mergeCredentials(undefined, dto.credentials),
    });
    await this.assertChannexPropertyUnclaimed(channel);
    if (channel.isActive) channel.lastSyncAt = new Date();
    return this.toPublicChannel(await this.otaChannelRepo.save(channel));
  }

  async updateChannel(
    id: string,
    dto: UpdateOtaChannelDto,
    actor?: UserPayload,
  ) {
    const channel = await this.getChannelForActor(id, actor);
    const changes: Partial<OtaChannel> = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.isActive !== undefined) changes.isActive = dto.isActive;
    if (dto.credentials !== undefined)
      changes.credentials = this.mergeCredentials(
        channel.credentials,
        dto.credentials,
      );
    if (changes.isActive !== undefined || changes.credentials !== undefined) {
      await this.assertChannexPropertyUnclaimed({
        id: channel.id,
        propertyId: channel.propertyId,
        type: channel.type,
        isActive: changes.isActive ?? channel.isActive,
        credentials: changes.credentials ?? channel.credentials,
      });
    }
    if (Object.keys(changes).length > 0)
      await this.otaChannelRepo.update(id, changes);
    return this.findChannelById(id, actor);
  }

  async deleteChannel(id: string, actor?: UserPayload) {
    const channel = await this.getChannelForActor(id, actor);
    const removed = await this.otaChannelRepo.remove(channel);
    return this.toPublicChannel(removed);
  }

  /** Manual refresh = a real reservation pull (no fake SUCCESS log). */
  async refreshChannel(id: string, actor: UserPayload) {
    const channel = await this.getChannelForActor(id, actor);
    if (channel.type !== 'channex') {
      throw new BadRequestException(
        `Manual refresh is not supported for "${channel.type}" channels`,
      );
    }
    return this.pullAndSyncReservations(id, actor);
  }

  // ===== OTA MAPPINGS =====

  async createMapping(dto: CreateOtaMappingDto, actor?: UserPayload) {
    const channel = await this.otaChannelRepo.findOne({
      where: { id: dto.channelId },
      select: ['id', 'propertyId'],
    });
    if (!channel) throw new NotFoundException('OTA Channel not found');
    this.assertPropertyAccess(channel.propertyId, actor);

    const roomType = await this.roomTypeRepo.findOne({
      where: { id: dto.roomTypeId, propertyId: channel.propertyId },
      select: ['id', 'propertyId'],
    });
    if (!roomType)
      throw new BadRequestException(
        'Room type not found in the same property as channel',
      );

    const existingPair = await this.otaMappingRepo.findOne({
      where: { channelId: dto.channelId, roomTypeId: dto.roomTypeId },
      select: ['id'],
    });
    if (existingPair)
      throw new BadRequestException('This room type is already mapped');

    const externalRoomId = dto.externalRoomId?.trim();
    if (externalRoomId) {
      const existingExternal = await this.otaMappingRepo.findOne({
        where: { channelId: dto.channelId, externalRoomId },
        select: ['id'],
      });
      if (existingExternal)
        throw new BadRequestException(
          'This external room id is already mapped in channel',
        );
    }

    const mapping = this.otaMappingRepo.create({
      ...dto,
      externalRoomId,
      externalRateId: dto.externalRateId?.trim(),
    });
    return this.otaMappingRepo.save(mapping);
  }

  async deleteMapping(id: string, actor?: UserPayload) {
    const mapping = await this.otaMappingRepo.findOne({
      where: { id },
      relations: ['channel'],
    });
    if (!mapping) throw new NotFoundException('Mapping not found');
    this.assertPropertyAccess(mapping.channel.propertyId, actor);
    const removed = await this.otaMappingRepo.remove(mapping);
    return { ...removed, channel: this.toPublicChannel(mapping.channel) };
  }

  // ===== SYNC LOGS =====

  async getSyncLogs(channelId: string, limit = 50, actor?: UserPayload) {
    const channel = await this.otaChannelRepo.findOne({
      where: { id: channelId },
      select: ['id', 'propertyId'],
    });
    if (!channel) throw new NotFoundException('OTA Channel not found');
    this.assertPropertyAccess(channel.propertyId, actor);

    const parsedLimit = Number(limit);
    const safeLimit = Math.min(
      200,
      Math.max(1, Number.isFinite(parsedLimit) ? Math.trunc(parsedLimit) : 50),
    );

    return this.syncLogRepo.find({
      where: { channelId },
      order: { timestamp: 'DESC' },
      take: safeLimit,
    });
  }
}
