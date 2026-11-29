import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import {
  ForbiddenException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { createHmac } from 'crypto';
import { ROLE } from '../user/enum/role';
import { OtaService, mapChannexBooking } from './ota.service';
import { OtaChannel } from './entities/ota-channel.entity';
import { OtaMapping } from './entities/ota-mapping.entity';
import { SyncLog, SyncStatus } from './entities/sync-log.entity';
import { RoomType } from '../room/entities/room-type.entity';
import { RoomStatus } from '../room/entities/room.entity';
import { BookingStatus } from '../booking/entities/booking.entity';
import { ChannexService } from './providers/channex.service';
import { ChannexBooking } from './dto/ota.dto';
import { addDaysToKey, BOOKING_CODE_INDEX } from '../booking/booking-helpers';
import { vnToday } from '../common/utils/date.util';

/** Chainable stand-in for a TypeORM SelectQueryBuilder. */
const queryBuilder = (result: { many?: unknown[]; raw?: unknown[] } = {}) => {
  const qb: Record<string, jest.Mock> = {};
  for (const method of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'orderBy',
    'setLock',
    'innerJoin',
    'distinct',
  ]) {
    qb[method] = jest.fn(() => qb);
  }
  qb.getMany = jest.fn(() => Promise.resolve(result.many ?? []));
  qb.getRawMany = jest.fn(() => Promise.resolve(result.raw ?? []));
  qb.getOne = jest.fn(() => Promise.resolve((result.many ?? [])[0] ?? null));
  qb.getRawOne = jest.fn(() => Promise.resolve({ total: 0 }));
  return qb;
};

/** Channex signing: hex HMAC-SHA256 of `${timestamp}.${rawBody}`. */
const signChannex = (rawBody: Buffer, timestamp: string, secret: string) =>
  createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody.toString()}`)
    .digest('hex');
const nowSeconds = () => String(Math.floor(Date.now() / 1000));

describe('OtaService', () => {
  let service: OtaService;
  let env: Record<string, string | undefined>;

  const configMock = { get: jest.fn((key: string) => env[key]) };

  const channelRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const mappingRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };
  const syncLogRepo = {
    find: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };
  const roomTypeRepo = {
    findOne: jest.fn(),
  };
  const channexService = {
    pushAvailability: jest.fn(),
    pushRestrictions: jest.fn(),
    pullBookings: jest.fn(),
    getBooking: jest.fn(),
    getBookingRevision: jest.fn(),
    pullBookingRevisionFeed: jest.fn(),
    ackBookingRevision: jest.fn(),
  };
  const manager = {
    find: jest.fn(),
    findOne: jest.fn(),
    count: jest.fn(),
    create: jest.fn((_entity: unknown, value: Record<string, unknown>) => ({
      ...value,
    })),
    save: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const dataSource = {
    manager,
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };

  const actor = {
    id: 'user-1',
    role: ROLE.INTERNAL_USER,
    propertyId: 'property-1',
  };

  const legacyPayload = {
    channelId: 'channel-1',
    channelType: 'channex',
    reservationId: 'RES-1',
    externalRoomId: 'ROOM-EXT-1',
    status: 'CONFIRMED',
  };

  /** Channex booking attributes as returned by GET /bookings/:id (flattened). */
  const channexBooking: ChannexBooking = {
    id: 'B-1',
    revision_id: 'rev-1',
    property_id: 'chx-prop-1',
    ota_reservation_code: 'BDC-123',
    ota_name: 'Booking.com',
    unique_id: 'BDC-BDC-123',
    status: 'new',
    arrival_date: '2026-11-01',
    departure_date: '2026-11-03',
    arrival_hour: '15:00',
    amount: '2000000.00',
    currency: 'VND',
    customer: {
      name: 'Jane',
      surname: 'Doe',
      mail: 'jane@example.com',
      phone: '+84901234567',
    },
    rooms: [
      {
        room_type_id: 'EXT-DLX',
        rate_plan_id: 'RP-1',
        amount: '2000000.00',
        checkin_date: '2026-11-01',
        checkout_date: '2026-11-03',
        occupancy: { adults: 2, children: 1, infants: 0 },
      },
    ],
  };

  beforeEach(async () => {
    // Reset (not just clear) so per-test implementations / queued values never leak
    jest.resetAllMocks();
    env = {};
    configMock.get.mockImplementation((key: string) => env[key]);
    manager.create.mockImplementation(
      (_entity: unknown, value: Record<string, unknown>) => ({ ...value }),
    );
    // TypeORM's find() always resolves to an array
    manager.find.mockResolvedValue([]);
    dataSource.transaction.mockImplementation(
      (work: (m: typeof manager) => unknown) => Promise.resolve(work(manager)),
    );
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OtaService,
        { provide: ConfigService, useValue: configMock },
        { provide: ChannexService, useValue: channexService },
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(OtaChannel), useValue: channelRepo },
        { provide: getRepositoryToken(OtaMapping), useValue: mappingRepo },
        { provide: getRepositoryToken(SyncLog), useValue: syncLogRepo },
        { provide: getRepositoryToken(RoomType), useValue: roomTypeRepo },
      ],
    }).compile();

    service = module.get<OtaService>(OtaService);
    mappingRepo.create.mockImplementation((value: unknown) => value);
    syncLogRepo.create.mockImplementation((value: Record<string, unknown>) => ({
      ...value,
    }));
    syncLogRepo.save.mockImplementation((value: unknown) =>
      Promise.resolve(value),
    );
    channelRepo.create.mockImplementation((value: unknown) => value);
    channelRepo.save.mockImplementation((value: unknown) =>
      Promise.resolve(value),
    );
    manager.save.mockImplementation((...args: unknown[]) => {
      const value = (args.length > 1 ? args[1] : args[0]) as Record<
        string,
        unknown
      >;
      return Promise.resolve({ id: value.id ?? 'generated-id', ...value });
    });
  });

  it('blocks channel access across properties', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: 'channel-1',
      propertyId: 'property-2',
      otaMappings: [],
    });

    await expect(
      service.findChannelById('channel-1', actor),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects mapping when room type is outside channel property', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: 'channel-1',
      propertyId: 'property-1',
    });
    roomTypeRepo.findOne.mockResolvedValue(null);

    await expect(
      service.createMapping(
        { channelId: 'channel-1', roomTypeId: 'room-type-2' },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects duplicate externalRoomId in same channel', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: 'channel-1',
      propertyId: 'property-1',
    });
    roomTypeRepo.findOne.mockResolvedValue({
      id: 'room-type-1',
      propertyId: 'property-1',
    });
    mappingRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'existing-mapping' });

    await expect(
      service.createMapping(
        {
          channelId: 'channel-1',
          roomTypeId: 'room-type-1',
          externalRoomId: 'OTA_ROOM_101',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('clamps sync-log limit and enforces channel ownership', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: 'channel-1',
      propertyId: 'property-1',
    });
    syncLogRepo.find.mockResolvedValue([]);

    await service.getSyncLogs('channel-1', 1000, actor);

    expect(syncLogRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { channelId: 'channel-1' },
        take: 200,
      }),
    );
  });

  describe('legacy webhook authentication', () => {
    const channel = {
      id: 'channel-1',
      type: 'channex',
      isActive: true,
      propertyId: 'property-1',
      credentials: { webhookSecret: 'secret-key' },
    };

    beforeEach(() => {
      channelRepo.findOne.mockResolvedValue(channel);
      mappingRepo.findOne.mockResolvedValue({
        id: 'mapping-1',
        roomType: { id: 'room-type-1', name: 'Deluxe' },
      });
    });

    it('rejects unsigned webhooks by default', async () => {
      await expect(
        service.processWebhook(legacyPayload),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(syncLogRepo.save).not.toHaveBeenCalled();
    });

    it('accepts unsigned webhooks only with OTA_WEBHOOK_ALLOW_UNSIGNED=true and logs it', async () => {
      env.OTA_WEBHOOK_ALLOW_UNSIGNED = 'true';
      channelRepo.findOne.mockResolvedValue({ ...channel, credentials: {} });

      await expect(service.processWebhook(legacyPayload)).resolves.toEqual({
        success: true,
        message: 'Webhook processed',
      });
      expect(syncLogRepo.create.mock.calls[0][0]).toMatchObject({
        channelId: 'channel-1',
        action: 'WEBHOOK_CONFIRMED',
        details: {
          security: {
            hasSignature: false,
            verified: false,
            missingSignatureAccepted: true,
          },
        },
      });
    });

    it('keeps requiring a signature when the channel has its own secret, even with OTA_WEBHOOK_ALLOW_UNSIGNED=true', async () => {
      env.OTA_WEBHOOK_ALLOW_UNSIGNED = 'true';

      await expect(service.processWebhook(legacyPayload)).rejects.toThrow(
        'Webhook signature is required',
      );
      expect(syncLogRepo.save).not.toHaveBeenCalled();
    });

    it('rejects an invalid legacy signature', async () => {
      const rawBody = Buffer.from(JSON.stringify(legacyPayload));
      await expect(
        service.processWebhook(
          legacyPayload,
          { legacySignature: 'sha256=invalid-signature' },
          rawBody,
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('verifies the legacy HMAC over the raw request bytes, not the re-serialized body', async () => {
      // Formatting differs from JSON.stringify(parsed) — only the raw bytes can match
      const rawBody = Buffer.from(JSON.stringify(legacyPayload, null, 2));
      const signature = createHmac('sha256', 'secret-key')
        .update(rawBody)
        .digest('hex');

      await expect(
        service.processWebhook(
          legacyPayload,
          { legacySignature: `sha256=${signature}` },
          rawBody,
        ),
      ).resolves.toEqual({ success: true, message: 'Webhook processed' });

      const reserialized = createHmac('sha256', 'secret-key')
        .update(JSON.stringify(legacyPayload))
        .digest('hex');
      await expect(
        service.processWebhook(
          legacyPayload,
          { legacySignature: `sha256=${reserialized}` },
          rawBody,
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('also accepts the Channex timestamped signature on the legacy format', async () => {
      const rawBody = Buffer.from(JSON.stringify(legacyPayload));
      const timestamp = nowSeconds();

      await expect(
        service.processWebhook(
          legacyPayload,
          {
            signature: signChannex(rawBody, timestamp, 'secret-key'),
            timestamp,
          },
          rawBody,
        ),
      ).resolves.toEqual({ success: true, message: 'Webhook processed' });
    });
  });

  describe('Channex webhooks', () => {
    const channel = {
      id: 'channel-1',
      name: 'Channex',
      type: 'channex',
      isActive: true,
      propertyId: 'property-1',
      credentials: {
        channexPropertyId: 'chx-prop-1',
        webhookSecret: 'secret-key',
      },
    };
    const otherChannel = {
      id: 'channel-2',
      name: 'Channex B',
      type: 'channex',
      isActive: true,
      propertyId: 'property-2',
      credentials: {
        channexPropertyId: 'chx-prop-2',
        webhookSecret: 'other-secret',
      },
    };

    const envelope = (event: string, payload?: Record<string, unknown>) => ({
      event,
      ...(payload ? { payload } : {}),
      property_id: 'chx-prop-1',
      user_id: 'chx-user',
      timestamp: '2026-10-25T00:00:00.000Z',
    });

    /** Signs like Channex (x-hmac-*) and calls processWebhook with the raw bytes. */
    const deliver = (
      body: unknown,
      options: { secret?: string; timestamp?: string; signature?: string } = {},
    ) => {
      const rawBody = Buffer.from(JSON.stringify(body));
      const timestamp = options.timestamp ?? nowSeconds();
      const signature =
        options.signature ??
        signChannex(rawBody, timestamp, options.secret ?? 'secret-key');
      return service.processWebhook(
        body,
        { signature, timestamp, keys: 'key-1' },
        rawBody,
      );
    };

    beforeEach(() => {
      channelRepo.find.mockResolvedValue([otherChannel, channel]);
      manager.findOne.mockImplementation((entity: { name?: string }) =>
        Promise.resolve(
          entity?.name === 'Property'
            ? { id: 'property-1', checkInTime: '14:00', checkOutTime: '12:00' }
            : null,
        ),
      );
      mappingRepo.find.mockResolvedValue([
        {
          roomTypeId: 'room-type-1',
          externalRoomId: 'EXT-DLX',
          roomType: { name: 'Deluxe' },
        },
      ]);
    });

    describe('signature verification', () => {
      const body = envelope('message', {
        property_id: 'chx-prop-1',
        message: 'hi',
      });

      it('accepts a valid x-hmac-signature-256 over `${timestamp}.${rawBody}`', async () => {
        await expect(deliver(body)).resolves.toEqual({
          success: true,
          message: 'Event message acknowledged',
        });
      });

      it('accepts a rotated signature pair when either one matches (comma or space separated)', async () => {
        const rawBody = Buffer.from(JSON.stringify(body));
        const timestamp = nowSeconds();
        const good = signChannex(rawBody, timestamp, 'secret-key');
        const old = signChannex(rawBody, timestamp, 'retired-key');

        await expect(
          deliver(body, { timestamp, signature: `${old},${good}` }),
        ).resolves.toMatchObject({ success: true });
        await expect(
          deliver(body, { timestamp, signature: `${good} ${old}` }),
        ).resolves.toMatchObject({ success: true });
      });

      it('rejects a signature made with another secret', async () => {
        await expect(
          deliver(body, { secret: 'wrong-secret' }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
      });

      it('rejects a body-only HMAC in x-hmac-signature-256 (timestamp must be signed)', async () => {
        const rawBody = Buffer.from(JSON.stringify(body));
        const bodyOnly = createHmac('sha256', 'secret-key')
          .update(rawBody)
          .digest('hex');
        await expect(
          deliver(body, { signature: bodyOnly }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
      });

      it('rejects a correctly signed but stale timestamp (replay protection)', async () => {
        const stale = String(Math.floor(Date.now() / 1000) - 6 * 60);
        await expect(deliver(body, { timestamp: stale })).rejects.toThrow(
          'outside the allowed window',
        );

        const future = String(Math.floor(Date.now() / 1000) + 6 * 60);
        await expect(
          deliver(body, { timestamp: future }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
      });

      it('rejects a signature without x-hmac-timestamp', async () => {
        const rawBody = Buffer.from(JSON.stringify(body));
        await expect(
          service.processWebhook(
            body,
            { signature: signChannex(rawBody, '', 'secret-key') },
            rawBody,
          ),
        ).rejects.toThrow('x-hmac-timestamp');
      });

      it('does not accept the legacy body-only header for the Channex format', async () => {
        const rawBody = Buffer.from(JSON.stringify(body));
        const legacy = createHmac('sha256', 'secret-key')
          .update(rawBody)
          .digest('hex');
        await expect(
          service.processWebhook(body, { legacySignature: legacy }, rawBody),
        ).rejects.toThrow('Webhook signature is required');
      });

      it('requires a signature for booking events (no unsigned cancellations)', async () => {
        const cancellation = envelope('booking_cancellation', {
          booking_id: 'B-1',
          revision_id: 'rev-2',
          property_id: 'chx-prop-1',
        });

        await expect(
          service.processWebhook(cancellation, {}, Buffer.from('{}')),
        ).rejects.toBeInstanceOf(UnauthorizedException);
        expect(channexService.getBooking).not.toHaveBeenCalled();
        expect(dataSource.transaction).not.toHaveBeenCalled();
      });

      it('falls back to OTA_WEBHOOK_SECRET when the channel has no secret', async () => {
        env.OTA_WEBHOOK_SECRET = 'env-secret';
        channelRepo.find.mockResolvedValue([
          { ...channel, credentials: { channexPropertyId: 'chx-prop-1' } },
        ]);

        await expect(
          deliver(body, { secret: 'env-secret' }),
        ).resolves.toMatchObject({ success: true });
      });
    });

    describe('routing', () => {
      it('resolves the channel by the envelope property_id, fetches the booking, imports it and acks the revision', async () => {
        channexService.getBooking.mockResolvedValue(channexBooking);
        channexService.ackBookingRevision.mockResolvedValue(undefined);
        manager.createQueryBuilder
          .mockReturnValueOnce(
            queryBuilder({
              many: [
                {
                  id: 'room-101',
                  roomNumber: '101',
                  status: RoomStatus.AVAILABLE,
                },
              ],
            }),
          )
          .mockReturnValueOnce(queryBuilder({ raw: [] }));

        const result = await deliver(
          envelope('booking_new', {
            booking_id: 'B-1',
            revision_id: 'rev-1',
            property_id: 'chx-prop-1',
          }),
        );

        expect(result).toEqual({
          success: true,
          action: 'created',
          overbooked: false,
          acknowledged: true,
        });
        expect(channexService.getBooking).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'channel-1' }),
          'B-1',
        );
        expect(channexService.ackBookingRevision).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'channel-1' }),
          'rev-1',
        );
        const booking = manager.create.mock.calls.find(
          ([entity]) => (entity as { name: string }).name === 'Booking',
        )?.[1];
        expect(booking).toMatchObject({
          bookingCode: 'CHX-B-1',
          propertyId: 'property-1',
          source: 'Booking.com',
        });
        expect(syncLogRepo.save).toHaveBeenLastCalledWith(
          expect.objectContaining({
            channelId: 'channel-1',
            action: 'WEBHOOK_BOOKING_NEW',
            status: SyncStatus.SUCCESS,
          }),
        );
      });

      it('uses payload.property_id when the envelope has none and verifies with that channel secret', async () => {
        channexService.getBooking.mockResolvedValue({
          ...channexBooking,
          property_id: 'chx-prop-2',
          status: 'cancelled',
        });
        channexService.ackBookingRevision.mockResolvedValue(undefined);
        manager.createQueryBuilder.mockReturnValueOnce(
          queryBuilder({ many: [] }),
        );

        const body = {
          event: 'booking_cancellation',
          payload: {
            booking_id: 'B-1',
            revision_id: 'rev-9',
            property_id: 'chx-prop-2',
          },
        };
        await expect(
          deliver(body, { secret: 'other-secret' }),
        ).resolves.toMatchObject({ success: true, action: 'not_found' });
        expect(channexService.getBooking).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'channel-2' }),
          'B-1',
        );
      });

      it('rejects webhooks for a Channex property with no active channel', async () => {
        await expect(
          deliver({ ...envelope('booking'), property_id: 'chx-unknown' }),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(channexService.getBooking).not.toHaveBeenCalled();
      });

      it('acknowledges non-booking events without touching bookings', async () => {
        await expect(
          deliver(envelope('ari', { property_id: 'chx-prop-1' })),
        ).resolves.toEqual({
          success: true,
          message: 'Event ari acknowledged',
        });
        expect(channexService.getBooking).not.toHaveBeenCalled();
        expect(syncLogRepo.save).not.toHaveBeenCalled();
      });

      it('cancels the booking on a cancellation revision', async () => {
        channexService.getBooking.mockResolvedValue({
          ...channexBooking,
          revision_id: 'rev-2',
          status: 'cancelled',
        });
        channexService.ackBookingRevision.mockResolvedValue(undefined);
        const existing = {
          id: 'booking-1',
          bookingCode: 'CHX-B-1',
          status: BookingStatus.CONFIRMED,
        };
        manager.createQueryBuilder.mockReturnValueOnce(
          queryBuilder({ many: [existing] }),
        );

        const result = await deliver(
          envelope('booking_cancellation', {
            booking_id: 'B-1',
            revision_id: 'rev-2',
            property_id: 'chx-prop-1',
          }),
        );

        expect(result).toMatchObject({
          action: 'cancelled',
          acknowledged: true,
        });
        expect(existing.status).toBe(BookingStatus.CANCELLED);
        expect(channexService.ackBookingRevision).toHaveBeenCalledWith(
          expect.anything(),
          'rev-2',
        );
      });

      it('fetches the revision when the payload only has a revision_id', async () => {
        channexService.getBookingRevision.mockResolvedValue({
          ...channexBooking,
          id: 'rev-3',
          booking_id: 'B-1',
          revision_id: undefined,
          status: 'cancelled',
        });
        channexService.ackBookingRevision.mockResolvedValue(undefined);
        manager.createQueryBuilder.mockReturnValueOnce(
          queryBuilder({ many: [] }),
        );

        await deliver(envelope('booking', { revision_id: 'rev-3' }));

        expect(channexService.getBookingRevision).toHaveBeenCalledWith(
          expect.anything(),
          'rev-3',
        );
        expect(channexService.ackBookingRevision).toHaveBeenCalledWith(
          expect.anything(),
          'rev-3',
        );
      });

      it('does not fail the import when the ack fails', async () => {
        channexService.getBooking.mockResolvedValue({
          ...channexBooking,
          status: 'cancelled',
        });
        channexService.ackBookingRevision.mockRejectedValue(
          new Error('Channex API error 500'),
        );
        manager.createQueryBuilder.mockReturnValueOnce(
          queryBuilder({ many: [] }),
        );

        await expect(
          deliver(
            envelope('booking_cancellation', {
              booking_id: 'B-1',
              revision_id: 'rev-1',
              property_id: 'chx-prop-1',
            }),
          ),
        ).resolves.toMatchObject({ success: true, acknowledged: false });
        expect(syncLogRepo.save).toHaveBeenLastCalledWith(
          expect.objectContaining({
            status: SyncStatus.SUCCESS,
            details: expect.objectContaining({
              ack: {
                revisionId: 'rev-1',
                acknowledged: false,
                error: 'Channex API error 500',
              },
            }),
          }),
        );
      });

      it('logs FAILED and does not ack when the import fails', async () => {
        channexService.getBooking.mockResolvedValue({
          ...channexBooking,
          departure_date: '2026-10-30',
        });

        await expect(
          deliver(
            envelope('booking_new', {
              booking_id: 'B-1',
              revision_id: 'rev-1',
              property_id: 'chx-prop-1',
            }),
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(channexService.ackBookingRevision).not.toHaveBeenCalled();
        expect(syncLogRepo.save).toHaveBeenLastCalledWith(
          expect.objectContaining({ status: SyncStatus.FAILED }),
        );
      });

      it('processes the revision feed when the webhook has no payload (send_data=false)', async () => {
        channexService.pullBookingRevisionFeed.mockResolvedValue([
          {
            ...channexBooking,
            id: 'rev-1',
            booking_id: 'B-1',
            status: 'cancelled',
          },
          {
            ...channexBooking,
            id: 'rev-2',
            booking_id: 'B-2',
            status: 'cancelled',
          },
        ]);
        channexService.ackBookingRevision.mockResolvedValue(undefined);
        manager.createQueryBuilder.mockImplementation(() =>
          queryBuilder({ many: [] }),
        );

        await expect(deliver(envelope('booking'))).resolves.toMatchObject({
          success: true,
          action: 'feed_processed',
          total: 2,
          imported: 2,
          acknowledged: 2,
        });
        expect(
          channexService.ackBookingRevision.mock.calls.map((c) => c[1]),
        ).toEqual(['rev-1', 'rev-2']);
      });
    });
  });

  describe('channel secrets', () => {
    const stored = {
      id: 'channel-1',
      name: 'Channex',
      type: 'channex',
      propertyId: 'property-1',
      credentials: {
        apiKey: 'live-api-key-123456',
        webhookSecret: 'whsec-abcdef',
        channexPropertyId: 'chx-prop',
      },
      otaMappings: [],
    };

    it('never returns apiKey / webhookSecret in clear text', async () => {
      channelRepo.findOne.mockResolvedValue(stored);

      const channel = await service.findChannelById('channel-1', actor);

      expect(channel.credentials).toEqual({
        apiKey: '****3456',
        webhookSecret: '****cdef',
        channexPropertyId: 'chx-prop',
      });
      expect(channel).toMatchObject({
        hasApiKey: true,
        hasWebhookSecret: true,
      });
    });

    it('keeps stored secrets when the masked value is sent back', async () => {
      channelRepo.findOne.mockResolvedValue(stored);

      await service.updateChannel(
        'channel-1',
        {
          credentials: {
            apiKey: '****3456',
            webhookSecret: '',
            channexPropertyId: 'chx-prop-2',
          },
        },
        actor,
      );

      expect(channelRepo.update).toHaveBeenCalledWith('channel-1', {
        credentials: {
          apiKey: 'live-api-key-123456',
          webhookSecret: 'whsec-abcdef',
          channexPropertyId: 'chx-prop-2',
        },
      });
    });
  });

  describe('Channex property linking', () => {
    const linked = {
      id: 'channel-9',
      name: 'Old Channex',
      type: 'channex',
      isActive: true,
      propertyId: 'property-1',
      credentials: { channexPropertyId: ' chx-prop ' },
    };
    const dto = {
      name: 'New Channex',
      type: 'channex',
      isActive: true,
      propertyId: 'property-1',
      credentials: { channexPropertyId: 'chx-prop' },
    };

    it('refuses a second active channel for the same Channex property', async () => {
      channelRepo.find.mockResolvedValue([linked]);

      await expect(service.createChannel(dto, actor)).rejects.toThrow(
        'Channex property chx-prop is already linked to channel "Old Channex"',
      );
      expect(channelRepo.save).not.toHaveBeenCalled();
    });

    it('does not name the channel of another hotel', async () => {
      channelRepo.find.mockResolvedValue([
        { ...linked, propertyId: 'property-2' },
      ]);

      await expect(service.createChannel(dto, actor)).rejects.toThrow(
        'already linked to another active channel',
      );
    });

    it('allows inactive channels and other Channex properties', async () => {
      channelRepo.find.mockResolvedValue([
        { ...linked, credentials: { channexPropertyId: 'chx-other' } },
      ]);
      await expect(service.createChannel(dto, actor)).resolves.toBeDefined();

      channelRepo.find.mockResolvedValue([linked]);
      await expect(
        service.createChannel({ ...dto, isActive: false }, actor),
      ).resolves.toBeDefined();
    });

    it('refuses re-activating a channel whose Channex property is now linked elsewhere', async () => {
      channelRepo.findOne.mockResolvedValue({
        ...linked,
        id: 'channel-1',
        isActive: false,
        otaMappings: [],
      });
      channelRepo.find.mockResolvedValue([linked]);

      await expect(
        service.updateChannel('channel-1', { isActive: true }, actor),
      ).rejects.toThrow('already linked');
      expect(channelRepo.update).not.toHaveBeenCalled();
    });

    it('does not clash with itself when its credentials are updated', async () => {
      channelRepo.findOne.mockResolvedValue({ ...linked, otaMappings: [] });
      channelRepo.find.mockResolvedValue([linked]);

      await service.updateChannel(
        'channel-9',
        { credentials: { channexPropertyId: 'chx-prop' } },
        actor,
      );
      expect(channelRepo.update).toHaveBeenCalled();
    });
  });

  it('refuses to fake a refresh for channels it cannot sync', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: 'channel-1',
      type: 'agoda',
      propertyId: 'property-1',
    });

    await expect(
      service.refreshChannel('channel-1', actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(syncLogRepo.save).not.toHaveBeenCalled();
  });

  describe('Channex booking mapping', () => {
    it('maps booking attributes to the import model', () => {
      expect(mapChannexBooking(channexBooking)).toEqual({
        externalId: 'B-1',
        revisionId: 'rev-1',
        channexPropertyId: 'chx-prop-1',
        status: 'new',
        arrivalDate: '2026-11-01',
        departureDate: '2026-11-03',
        amount: 2000000,
        customer: {
          name: 'Jane Doe',
          email: 'jane@example.com',
          phone: '+84901234567',
        },
        rooms: [{ externalRoomId: 'EXT-DLX', amount: 2000000 }],
        adults: 2,
        children: 1,
        infants: 0,
        source: 'Booking.com',
        notes:
          '[Channex] Booking.com #BDC-123 · 2000000.00 VND · arrival 15:00',
      });
    });

    it('keys revisions by booking_id and prefers the booking-level occupancy', () => {
      const mapped = mapChannexBooking({
        id: 'rev-7',
        booking_id: 'B-7',
        status: 'modified',
        occupancy: { adults: 3, children: 0, infants: 1 },
        rooms: [
          { room_type_id: 'A', occupancy: { adults: 1 } },
          { room_type_id: 'B', occupancy: { adults: 1 } },
        ],
        customer: { surname: 'Nguyen' },
      });
      expect(mapped).toMatchObject({
        externalId: 'B-7',
        revisionId: 'rev-7',
        status: 'modified',
        adults: 3,
        children: 0,
        infants: 1,
        customer: { name: 'Nguyen' },
        source: 'channex',
        rooms: [{ externalRoomId: 'A' }, { externalRoomId: 'B' }],
      });
    });

    it('treats an unknown status as a modification and requires a booking id', () => {
      expect(mapChannexBooking({ id: 'B-1', status: 'weird' }).status).toBe(
        'modified',
      );
      expect(() => mapChannexBooking({ status: 'new' })).toThrow(
        BadRequestException,
      );
    });
  });

  describe('Channex booking import', () => {
    const channel = {
      id: 'channel-1',
      type: 'channex',
      propertyId: 'property-1',
      credentials: { channexPropertyId: 'chx-prop-1' },
    } as OtaChannel;

    beforeEach(() => {
      manager.findOne.mockImplementation((entity: { name?: string }) =>
        Promise.resolve(
          entity?.name === 'Property'
            ? { id: 'property-1', checkInTime: '14:00', checkOutTime: '12:00' }
            : null,
        ),
      );
      mappingRepo.find.mockResolvedValue([
        {
          roomTypeId: 'room-type-1',
          externalRoomId: 'EXT-DLX',
          roomType: { name: 'Deluxe' },
        },
      ]);
    });

    it('relies on the unique bookingCode index for idempotency', async () => {
      const duplicate = new QueryFailedError(
        'INSERT',
        [],
        Object.assign(new Error('duplicate key'), {
          code: '23505',
          constraint: BOOKING_CODE_INDEX,
        }),
      );
      dataSource.transaction.mockRejectedValueOnce(duplicate);

      await expect(
        service.importChannexBooking(channel, channexBooking),
      ).resolves.toEqual({
        success: true,
        action: 'already_exists',
      });
    });

    it('rejects reversed OTA stays', async () => {
      await expect(
        service.importChannexBooking(channel, {
          ...channexBooking,
          departure_date: '2026-10-30',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a booking of another Channex property', async () => {
      await expect(
        service.importChannexBooking(channel, {
          ...channexBooking,
          property_id: 'chx-prop-2',
        }),
      ).rejects.toThrow('another Channex property');
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('assigns a free room of the mapped type at the OTA nightly rate', async () => {
      manager.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilder({
            many: [
              {
                id: 'room-101',
                roomNumber: '101',
                status: RoomStatus.AVAILABLE,
              },
            ],
          }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [] }));

      const result = await service.importChannexBooking(
        channel,
        channexBooking,
      );

      expect(result).toMatchObject({ action: 'created', overbooked: false });
      const bookingRoom = manager.create.mock.calls.find(
        ([entity]) => (entity as { name: string }).name === 'BookingRoom',
      );
      expect(bookingRoom?.[1]).toEqual({
        bookingId: 'generated-id',
        roomId: 'room-101',
        priceAtBooking: 1000000,
      });
      const booking = manager.create.mock.calls.find(
        ([entity]) => (entity as { name: string }).name === 'Booking',
      )?.[1];
      // 14:00 / 12:00 Vietnam time
      expect(booking).toMatchObject({
        bookingCode: 'CHX-B-1',
        checkIn: new Date('2026-11-01T07:00:00.000Z'),
        checkOut: new Date('2026-11-03T05:00:00.000Z'),
        source: 'Booking.com',
        totalAmount: 2000000,
        adults: 2,
        children: 1,
        infants: 0,
      });
      expect(booking?.notes).toContain('#BDC-123');
      const guest = manager.create.mock.calls.find(
        ([entity]) => (entity as { name: string }).name === 'Guest',
      )?.[1];
      expect(guest).toEqual({
        name: 'Jane Doe',
        email: 'jane@example.com',
        phone: '+84901234567',
        propertyId: 'property-1',
      });
    });

    it('still saves the booking but records the overbooking when no room is free', async () => {
      manager.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilder({
            many: [
              {
                id: 'room-101',
                roomNumber: '101',
                status: RoomStatus.AVAILABLE,
              },
            ],
          }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [{ roomId: 'room-101' }] }));

      const result = await service.importChannexBooking(
        channel,
        channexBooking,
      );

      expect(result).toMatchObject({
        action: 'created',
        overbooked: true,
        unassignedRoomTypes: ['Deluxe'],
      });
      const savedNotes = manager.save.mock.calls
        .map(
          (args) => (args.length > 1 ? args[1] : args[0]) as { notes?: string },
        )
        .find((value) => value.notes?.includes('[OVERBOOKING'));
      expect(savedNotes?.notes).toContain('no free room for Deluxe');
    });
  });

  describe('Channex booking modification', () => {
    const channel = {
      id: 'channel-1',
      type: 'channex',
      propertyId: 'property-1',
      credentials: { channexPropertyId: 'chx-prop-1' },
    } as OtaChannel;
    const stored = {
      id: 'booking-1',
      bookingCode: 'CHX-B-1',
      propertyId: 'property-1',
      status: BookingStatus.CONFIRMED,
      checkIn: new Date('2026-11-01T07:00:00.000Z'),
      checkOut: new Date('2026-11-03T05:00:00.000Z'),
      totalAmount: 1800000,
      unassignedRooms: [],
    };
    const modified = (rooms: Array<{ type: string; amount: string }>) => ({
      ...channexBooking,
      status: 'modified',
      amount: String(rooms.reduce((sum, room) => sum + Number(room.amount), 0)),
      rooms: rooms.map((room) => ({
        ...channexBooking.rooms![0],
        room_type_id: room.type,
        amount: room.amount,
      })),
    });
    const bookingRoom = {
      id: 'br-1',
      bookingId: 'booking-1',
      roomId: 'room-101',
      priceAtBooking: 900000,
    };
    const entityName = (entity: unknown) => (entity as { name?: string }).name;

    beforeEach(() => {
      manager.findOne.mockImplementation((entity: { name?: string }) =>
        Promise.resolve(
          entity?.name === 'Property'
            ? { id: 'property-1', checkInTime: '14:00', checkOutTime: '12:00' }
            : entity?.name === 'Booking'
              ? { id: 'booking-1' }
              : null,
        ),
      );
      mappingRepo.find.mockResolvedValue([
        {
          roomTypeId: 'room-type-1',
          externalRoomId: 'EXT-DLX',
          roomType: { name: 'Deluxe' },
        },
        {
          roomTypeId: 'room-type-2',
          externalRoomId: 'EXT-STD',
          roomType: { name: 'Standard' },
        },
      ]);
      manager.createQueryBuilder.mockImplementation(() => queryBuilder());
    });

    const room = (id: string, roomTypeId: string) => ({
      id,
      roomTypeId,
      roomNumber: id.replace('room-', ''),
      status: RoomStatus.AVAILABLE,
    });
    const lastSavedBooking = () =>
      manager.save.mock.calls
        .filter(([entity]) => entityName(entity) === 'Booking')
        .at(-1)?.[1] as {
        notes?: string;
        unassignedRooms?: unknown[];
      };
    const createdBookingRooms = () =>
      manager.create.mock.calls.filter(
        ([entity]) => entityName(entity) === 'BookingRoom',
      );

    it('keeps a room of another type (staff decision) and only flags the OTA type change', async () => {
      const kept = { ...bookingRoom };
      manager.find.mockImplementation((entity: unknown) =>
        Promise.resolve(entityName(entity) === 'BookingRoom' ? [kept] : []),
      );
      manager.createQueryBuilder
        .mockReturnValueOnce(queryBuilder({ many: [{ ...stored }] }))
        .mockReturnValueOnce(
          queryBuilder({ many: [room('room-101', 'room-type-1')] }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [] }));

      const result = await service.importChannexBooking(
        channel,
        modified([{ type: 'EXT-STD', amount: '1600000.00' }]),
      );

      expect(result).toMatchObject({ action: 'updated', overbooked: false });
      expect(manager.delete).not.toHaveBeenCalled();
      expect(createdBookingRooms()).toEqual([]);
      expect(kept).toMatchObject({
        roomId: 'room-101',
        priceAtBooking: 800000,
      });
      expect(lastSavedBooking().notes).toContain(
        'the OTA now sells Standard; room 101 is kept',
      );
    });

    it('does not repeat the same note on every pull', async () => {
      const kept = { ...bookingRoom };
      manager.find.mockImplementation((entity: unknown) =>
        Promise.resolve(entityName(entity) === 'BookingRoom' ? [kept] : []),
      );
      const notes =
        '[OTA 2026-11-01T00:00:00.000Z] the OTA now sells Standard; room 101 is kept — move the guest if needed';
      manager.createQueryBuilder
        .mockReturnValueOnce(queryBuilder({ many: [{ ...stored, notes }] }))
        .mockReturnValueOnce(
          queryBuilder({ many: [room('room-101', 'room-type-1')] }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [] }));

      await service.importChannexBooking(
        channel,
        modified([{ type: 'EXT-STD', amount: '1600000.00' }]),
      );

      expect(lastSavedBooking().notes).toBe(notes);
    });

    it('releases rooms only when the OTA sells fewer of them', async () => {
      const first = { ...bookingRoom };
      const second = { ...bookingRoom, id: 'br-2', roomId: 'room-102' };
      manager.find.mockImplementation((entity: unknown) =>
        Promise.resolve(
          entityName(entity) === 'BookingRoom' ? [first, second] : [],
        ),
      );
      manager.createQueryBuilder
        .mockReturnValueOnce(queryBuilder({ many: [{ ...stored }] }))
        .mockReturnValueOnce(
          queryBuilder({
            many: [
              room('room-101', 'room-type-1'),
              room('room-102', 'room-type-1'),
            ],
          }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [] }));

      await service.importChannexBooking(
        channel,
        modified([{ type: 'EXT-DLX', amount: '2000000.00' }]),
      );

      expect(entityName(manager.delete.mock.calls[0]?.[0])).toBe('BookingRoom');
      expect(manager.delete.mock.calls[0]?.[1]).toEqual({
        id: expect.objectContaining({ _value: ['br-2'] }),
      });
      expect(lastSavedBooking().notes).toContain(
        'room(s) 102 no longer in the reservation: released',
      );
    });

    it('never adds a second room to an in-house guest for a type change', async () => {
      const kept = { ...bookingRoom };
      manager.find.mockImplementation((entity: unknown) =>
        Promise.resolve(entityName(entity) === 'BookingRoom' ? [kept] : []),
      );
      manager.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilder({
            many: [{ ...stored, status: BookingStatus.CHECKED_IN }],
          }),
        )
        .mockReturnValueOnce(
          queryBuilder({ many: [room('room-101', 'room-type-1')] }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [] }));

      await service.importChannexBooking(
        channel,
        modified([{ type: 'EXT-STD', amount: '2000000.00' }]),
      );

      expect(createdBookingRooms()).toEqual([]);
      expect(manager.delete).not.toHaveBeenCalled();
      expect(kept.roomId).toBe('room-101');
    });

    it('keeps the sold price of a room it cannot place in the room charge', async () => {
      const kept = { ...bookingRoom };
      manager.find.mockImplementation((entity: unknown) =>
        Promise.resolve(entityName(entity) === 'BookingRoom' ? [kept] : []),
      );
      manager.createQueryBuilder
        .mockReturnValueOnce(queryBuilder({ many: [{ ...stored }] }))
        .mockReturnValueOnce(
          queryBuilder({
            many: [
              { id: 'room-101', roomTypeId: 'room-type-1', roomNumber: '101' },
            ],
          }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [] }))
        // the only Deluxe room is the one the booking already holds
        .mockReturnValueOnce(
          queryBuilder({
            many: [
              {
                id: 'room-101',
                roomTypeId: 'room-type-1',
                roomNumber: '101',
                status: RoomStatus.AVAILABLE,
              },
            ],
          }),
        )
        .mockReturnValueOnce(queryBuilder({ raw: [] }));

      const result = await service.importChannexBooking(
        channel,
        modified([
          { type: 'EXT-DLX', amount: '2000000.00' },
          { type: 'EXT-DLX', amount: '2000000.00' },
        ]),
      );

      expect(result).toMatchObject({
        action: 'updated',
        overbooked: true,
        unassignedRoomTypes: ['Deluxe'],
      });
      expect(kept.priceAtBooking).toBe(1000000);
      const savedBooking = manager.save.mock.calls
        .filter(([entity]) => entityName(entity) === 'Booking')
        .at(-1)?.[1] as { unassignedRooms?: unknown[] };
      expect(savedBooking.unassignedRooms).toEqual([
        { roomTypeId: 'room-type-1', label: 'Deluxe', nightly: 1000000 },
      ]);
      // 2 nights × (1M assigned + 1M unassigned): nothing the OTA sold is lost
      expect(manager.update).toHaveBeenCalledWith(
        expect.anything(),
        { id: 'booking-1' },
        expect.objectContaining({ totalAmount: 4000000 }),
      );
    });
  });

  describe('ARI', () => {
    const channel = {
      id: 'channel-1',
      type: 'channex',
      propertyId: 'property-1',
      credentials: { channexPropertyId: 'chx-prop' },
    } as OtaChannel;

    it('pushes per-night availability compressed into date ranges and the base price as rate', async () => {
      roomTypeRepo.findOne.mockResolvedValue({
        id: 'room-type-1',
        name: 'Deluxe',
        basePrice: 1500000,
      });
      manager.find.mockResolvedValue([
        { id: 'A', status: RoomStatus.AVAILABLE },
        { id: 'B', status: RoomStatus.OCCUPIED },
        { id: 'C', status: RoomStatus.CLEANING },
        { id: 'D', status: RoomStatus.BLOCKED },
      ]);
      // Vietnam nights: A on 11-02 and 11-03, B on 11-03 (one multi-room booking counts per room)
      manager.createQueryBuilder.mockReturnValueOnce(
        queryBuilder({
          raw: [
            {
              roomId: 'A',
              checkIn: new Date('2026-11-02T07:00:00Z'),
              checkOut: new Date('2026-11-04T05:00:00Z'),
            },
            {
              roomId: 'B',
              checkIn: new Date('2026-11-03T07:00:00Z'),
              checkOut: new Date('2026-11-04T05:00:00Z'),
            },
          ],
        }),
      );

      const { availability, restrictions, ratesSkipped } =
        await service.buildAriValues(
          channel,
          [
            {
              roomTypeId: 'room-type-1',
              externalRoomId: 'EXT-1',
            } as OtaMapping,
          ],
          {
            channexPropertyId: 'chx-prop',
            channexRatePlanId: 'rate-1',
            fromKey: '2026-11-01',
            toKey: '2026-11-05',
          },
        );

      expect(availability).toEqual([
        {
          property_id: 'chx-prop',
          room_type_id: 'EXT-1',
          date_from: '2026-11-01',
          date_to: '2026-11-01',
          availability: 3,
        },
        {
          property_id: 'chx-prop',
          room_type_id: 'EXT-1',
          date_from: '2026-11-02',
          date_to: '2026-11-02',
          availability: 2,
        },
        {
          property_id: 'chx-prop',
          room_type_id: 'EXT-1',
          date_from: '2026-11-03',
          date_to: '2026-11-03',
          availability: 1,
        },
        {
          property_id: 'chx-prop',
          room_type_id: 'EXT-1',
          date_from: '2026-11-04',
          date_to: '2026-11-05',
          availability: 3,
        },
      ]);
      expect(restrictions).toEqual([
        {
          property_id: 'chx-prop',
          rate_plan_id: 'rate-1',
          date_from: '2026-11-01',
          date_to: '2026-11-05',
          rate: '1500000.00',
        },
      ]);
      expect(ratesSkipped).toEqual([]);
    });

    it('only uses mapping rate plans when several room types are mapped', async () => {
      roomTypeRepo.findOne.mockImplementation(
        ({ where }: { where: { id: string } }) =>
          Promise.resolve({
            id: where.id,
            name: where.id === 'rt-1' ? 'Deluxe' : 'Suite',
            basePrice: where.id === 'rt-1' ? 1000000 : 0,
          }),
      );
      manager.find.mockResolvedValue([
        { id: 'A', status: RoomStatus.AVAILABLE },
      ]);
      manager.createQueryBuilder.mockImplementation(() =>
        queryBuilder({ raw: [] }),
      );

      const { restrictions, ratesSkipped } = await service.buildAriValues(
        channel,
        [
          {
            roomTypeId: 'rt-1',
            externalRoomId: 'EXT-1',
            externalRateId: 'RP-1',
          },
          {
            roomTypeId: 'rt-2',
            externalRoomId: 'EXT-2',
            externalRateId: 'RP-2',
          },
          { roomTypeId: 'rt-3', externalRoomId: 'EXT-3' },
        ] as OtaMapping[],
        {
          channexPropertyId: 'chx-prop',
          channexRatePlanId: 'channel-level-rate',
          fromKey: '2026-11-01',
          toKey: '2026-11-02',
        },
      );

      expect(restrictions.map((r) => r.rate_plan_id)).toEqual(['RP-1']);
      expect(ratesSkipped).toEqual([
        'Suite: base price must be greater than 0',
        'Suite: no rate plan id on the mapping',
      ]);
    });

    it('never pushes past dates and skips rates (noted in the sync log) when no rate plan is mapped', async () => {
      const today = vnToday();
      channelRepo.findOne.mockResolvedValue({ ...channel, otaMappings: [] });
      mappingRepo.find.mockResolvedValue([
        { roomTypeId: 'room-type-1', externalRoomId: 'EXT-1' },
        { roomTypeId: 'room-type-1', externalRoomId: 'EXT-2' },
      ]);
      roomTypeRepo.findOne.mockResolvedValue({
        id: 'room-type-1',
        name: 'Deluxe',
        basePrice: 1500000,
      });
      manager.find.mockResolvedValue([
        { id: 'A', status: RoomStatus.AVAILABLE },
      ]);
      manager.createQueryBuilder.mockImplementation(() =>
        queryBuilder({ raw: [] }),
      );
      channexService.pushAvailability.mockResolvedValue({
        success: true,
        values: 2,
      });

      const result = await service.pushChannelARI(
        'channel-1',
        { dateFrom: '2020-01-01', dateTo: addDaysToKey(today, 3) },
        actor,
      );

      const [, values, logDetails] =
        channexService.pushAvailability.mock.calls[0];
      expect(
        values.every((v: { date_from: string }) => v.date_from >= today),
      ).toBe(true);
      expect(values[0]).toMatchObject({
        date_from: today,
        date_to: addDaysToKey(today, 3),
        availability: 1,
      });
      expect(logDetails).toMatchObject({
        dateFrom: today,
        rates: expect.stringContaining('not pushed'),
      });
      expect(channexService.pushRestrictions).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        success: true,
        dateFrom: today,
        rates: { pushed: false },
      });
    });

    it('reports a failed sync when Channex returns meta.warnings', async () => {
      const today = vnToday();
      channelRepo.findOne.mockResolvedValue({ ...channel, otaMappings: [] });
      mappingRepo.find.mockResolvedValue([
        {
          roomTypeId: 'room-type-1',
          externalRoomId: 'EXT-1',
          externalRateId: 'RP-1',
        },
      ]);
      roomTypeRepo.findOne.mockResolvedValue({
        id: 'room-type-1',
        name: 'Deluxe',
        basePrice: 1500000,
      });
      manager.find.mockResolvedValue([
        { id: 'A', status: RoomStatus.AVAILABLE },
      ]);
      manager.createQueryBuilder.mockImplementation(() =>
        queryBuilder({ raw: [] }),
      );
      channexService.pushAvailability.mockResolvedValue({
        success: true,
        values: 1,
      });
      const warnings = [
        { rate_plan_id: 'RP-1', warning: 'rate must be greater than 0' },
      ];
      channexService.pushRestrictions.mockResolvedValue({
        success: false,
        values: 1,
        warnings,
      });

      const result = await service.pushChannelARI(
        'channel-1',
        { dateTo: addDaysToKey(today, 1) },
        actor,
      );

      expect(channexService.pushRestrictions).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'channel-1' }),
        [
          {
            property_id: 'chx-prop',
            rate_plan_id: 'RP-1',
            date_from: today,
            date_to: addDaysToKey(today, 1),
            rate: '1500000.00',
          },
        ],
        expect.any(Object),
      );
      expect(result).toMatchObject({
        success: false,
        rates: { pushed: true, success: false, warnings },
      });
    });

    it('closes inactive room types: availability 0 and no rate', async () => {
      roomTypeRepo.findOne.mockResolvedValue({
        id: 'room-type-1',
        name: 'Deluxe',
        basePrice: 1500000,
        isActive: false,
      });

      const { availability, restrictions, ratesSkipped } =
        await service.buildAriValues(
          channel,
          [
            {
              roomTypeId: 'room-type-1',
              externalRoomId: 'EXT-1',
            } as OtaMapping,
          ],
          {
            channexPropertyId: 'chx-prop',
            channexRatePlanId: 'rate-1',
            fromKey: '2026-11-01',
            toKey: '2026-11-05',
          },
        );

      expect(availability).toEqual([
        {
          property_id: 'chx-prop',
          room_type_id: 'EXT-1',
          date_from: '2026-11-01',
          date_to: '2026-11-05',
          availability: 0,
        },
      ]);
      expect(restrictions).toEqual([]);
      expect(ratesSkipped).toEqual([
        'Deluxe: room type is inactive (availability 0)',
      ]);
      // no room lookup for an inactive type
      expect(
        manager.find.mock.calls.filter(
          ([entity]) => (entity as { name?: string }).name === 'Room',
        ),
      ).toEqual([]);
    });

    it('does not offer again rooms that were sold but are still unassigned', async () => {
      roomTypeRepo.findOne.mockResolvedValue({
        id: 'room-type-1',
        name: 'Deluxe',
        basePrice: 1500000,
      });
      manager.find.mockImplementation((entity: { name?: string }) =>
        Promise.resolve(
          entity.name === 'Booking'
            ? [
                {
                  id: 'b-1',
                  checkIn: new Date('2026-11-02T07:00:00Z'),
                  checkOut: new Date('2026-11-04T05:00:00Z'),
                  unassignedRooms: [
                    { roomTypeId: 'room-type-1', label: 'Deluxe', nightly: 1 },
                    { roomTypeId: 'room-type-9', label: 'Other', nightly: 1 },
                  ],
                },
              ]
            : [
                { id: 'A', status: RoomStatus.AVAILABLE },
                { id: 'B', status: RoomStatus.AVAILABLE },
              ],
        ),
      );
      manager.createQueryBuilder.mockReturnValueOnce(queryBuilder({ raw: [] }));

      const { availability } = await service.buildAriValues(
        channel,
        [{ roomTypeId: 'room-type-1', externalRoomId: 'EXT-1' } as OtaMapping],
        {
          channexPropertyId: 'chx-prop',
          fromKey: '2026-11-01',
          toKey: '2026-11-05',
        },
      );

      expect(
        availability.map(({ date_from, date_to, availability: free }) => [
          date_from,
          date_to,
          free,
        ]),
      ).toEqual([
        ['2026-11-01', '2026-11-01', 2],
        ['2026-11-02', '2026-11-03', 1],
        ['2026-11-04', '2026-11-05', 2],
      ]);
    });

    it('never pushes to a Channex property other than the one stored on the channel', async () => {
      channelRepo.findOne.mockResolvedValue({ ...channel, otaMappings: [] });
      mappingRepo.find.mockResolvedValue([
        { roomTypeId: 'room-type-1', externalRoomId: 'EXT-1' },
      ]);

      await expect(
        service.pushChannelARI(
          'channel-1',
          { channexPropertyId: 'someone-elses-prop' },
          actor,
        ),
      ).rejects.toThrow('does not match this channel');

      channelRepo.findOne.mockResolvedValue({
        ...channel,
        credentials: {},
        otaMappings: [],
      });
      await expect(
        service.pushChannelARI(
          'channel-1',
          { channexPropertyId: 'chx-prop' },
          actor,
        ),
      ).rejects.toThrow('Set the Channex property id on this channel');
      expect(channexService.pushAvailability).not.toHaveBeenCalled();
    });

    it('rejects a window that is entirely in the past', async () => {
      channelRepo.findOne.mockResolvedValue({ ...channel, otaMappings: [] });
      mappingRepo.find.mockResolvedValue([
        { roomTypeId: 'room-type-1', externalRoomId: 'EXT-1' },
      ]);

      await expect(
        service.pushChannelARI(
          'channel-1',
          { dateFrom: '2020-01-01', dateTo: '2020-01-05' },
          actor,
        ),
      ).rejects.toThrow('entirely in the past');
      expect(channexService.pushAvailability).not.toHaveBeenCalled();
    });
  });

  describe('reservation pull', () => {
    it('pulls current bookings from GET /bookings and upserts them', async () => {
      channelRepo.findOne.mockResolvedValue({
        id: 'channel-1',
        type: 'channex',
        propertyId: 'property-1',
        credentials: { channexPropertyId: 'chx-prop-1' },
      });
      channexService.pullBookings.mockResolvedValue([
        { ...channexBooking, status: 'cancelled' },
      ]);
      manager.createQueryBuilder.mockReturnValueOnce(
        queryBuilder({ many: [] }),
      );

      const result = await service.pullAndSyncReservations('channel-1', actor);

      expect(channexService.pullBookings).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'channel-1' }),
        { 'filter[departure_date][gte]': vnToday() },
      );
      expect(result).toMatchObject({
        success: true,
        total: 1,
        ignored: 1,
        failed: 0,
      });
      expect(channelRepo.update).toHaveBeenCalledWith(
        'channel-1',
        expect.objectContaining({ lastSyncAt: expect.any(Date) }),
      );
    });

    it('reports a failed pull (and keeps lastSyncAt) when every reservation fails', async () => {
      channelRepo.findOne.mockResolvedValue({
        id: 'channel-1',
        type: 'channex',
        propertyId: 'property-1',
        credentials: { channexPropertyId: 'chx-prop-1' },
      });
      // Bookings of another Channex property are rejected by the import
      channexService.pullBookings.mockResolvedValue([
        { ...channexBooking, property_id: 'chx-prop-2' },
      ]);

      const result = await service.pullAndSyncReservations('channel-1', actor);

      expect(result).toMatchObject({ success: false, total: 1, failed: 1 });
      expect(syncLogRepo.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: SyncStatus.FAILED,
          details: expect.objectContaining({ failed: 1 }),
        }),
      );
      expect(channelRepo.update).not.toHaveBeenCalled();
    });

    it('marks failed pulls in the sync log', async () => {
      channelRepo.findOne.mockResolvedValue({
        id: 'channel-1',
        type: 'channex',
        propertyId: 'property-1',
      });
      channexService.pullBookings.mockRejectedValue(
        new Error('Channex API timed out'),
      );

      await expect(
        service.pullAndSyncReservations('channel-1', actor),
      ).rejects.toThrow('timed out');
      expect(syncLogRepo.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: SyncStatus.FAILED }),
      );
    });
  });
});
