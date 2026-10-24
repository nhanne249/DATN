import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { OtaChannel } from '../entities/ota-channel.entity';
import { SyncLog, SyncStatus } from '../entities/sync-log.entity';
import {
  ChannexService,
  CHANNEX_PRODUCTION_URL,
  CHANNEX_STAGING_URL,
} from './channex.service';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('ChannexService', () => {
  let env: Record<string, string | undefined>;
  let fetchMock: jest.SpyInstance;
  const syncLogRepo = {
    create: jest.fn((value: Record<string, unknown>) => ({ ...value })),
    save: jest.fn((value: unknown) => Promise.resolve(value)),
  };

  const channel = {
    id: 'channel-1',
    type: 'channex',
    propertyId: 'property-1',
    credentials: { apiKey: 'chx-key', channexPropertyId: 'chx-prop-1' },
  } as OtaChannel;

  const build = () =>
    new ChannexService(
      { get: (key: string) => env[key] } as unknown as ConfigService,
      syncLogRepo as unknown as Repository<SyncLog>,
    );

  const lastSavedLog = () =>
    syncLogRepo.save.mock.calls[syncLogRepo.save.mock.calls.length - 1][0] as {
      status: SyncStatus;
      details: Record<string, unknown>;
    };

  beforeEach(() => {
    jest.clearAllMocks();
    env = {};
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => fetchMock.mockRestore());

  it('uses app.channex.io in production and staging.channex.io for sandbox', () => {
    expect(CHANNEX_PRODUCTION_URL).toBe('https://app.channex.io/api/v1');
    expect(CHANNEX_STAGING_URL).toBe('https://staging.channex.io/api/v1');
    expect(build().apiUrl(channel)).toBe(CHANNEX_PRODUCTION_URL);

    env.CHANNEX_SANDBOX = 'true';
    const sandbox = build();
    expect(sandbox.apiUrl(channel)).toBe(CHANNEX_STAGING_URL);
    // An explicit per-channel flag wins over the environment default
    expect(
      sandbox.apiUrl({
        ...channel,
        credentials: { ...channel.credentials, sandbox: false },
      } as OtaChannel),
    ).toBe(CHANNEX_PRODUCTION_URL);
  });

  it('POSTs availability to /availability with the user-api-key header', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [{ id: 'task-1', type: 'task' }],
        meta: { message: 'Success' },
      }),
    );
    const values = [
      {
        property_id: 'chx-prop-1',
        room_type_id: 'rt-1',
        date_from: '2026-11-01',
        date_to: '2026-11-05',
        availability: 3,
      },
    ];

    await expect(build().pushAvailability(channel, values)).resolves.toEqual({
      success: true,
      values: 1,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://app.channex.io/api/v1/availability');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'user-api-key': 'chx-key' });
    expect(JSON.parse(init.body as string)).toEqual({ values });
    expect(lastSavedLog()).toMatchObject({
      action: 'PUSH_AVAILABILITY',
      status: SyncStatus.SUCCESS,
    });
  });

  it('treats HTTP 200 with meta.warnings as a FAILED sync', async () => {
    const warnings = [
      {
        date: '2026-11-01',
        rate_plan_id: 'rp-1',
        warning: { rate: ['must be greater than 0'] },
      },
    ];
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [{ id: 'task-1', type: 'task' }],
        meta: { message: 'Success', warnings },
      }),
    );

    const result = await build().pushRestrictions(
      channel,
      [
        {
          property_id: 'chx-prop-1',
          rate_plan_id: 'rp-1',
          date_from: '2026-11-01',
          date_to: '2026-11-01',
          rate: '0.00',
        },
      ],
      { dateFrom: '2026-11-01' },
    );

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://app.channex.io/api/v1/restrictions',
    );
    expect(result).toEqual({ success: false, values: 1, warnings });
    expect(lastSavedLog()).toMatchObject({
      action: 'PUSH_RATES',
      status: SyncStatus.FAILED,
      details: expect.objectContaining({ warnings, dateFrom: '2026-11-01' }),
    });
  });

  it('logs FAILED and rethrows on HTTP errors', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ errors: { code: 'unauthorized' } }, 401),
    );

    await expect(build().pushAvailability(channel, [])).rejects.toThrow(
      'Channex API error 401',
    );
    expect(lastSavedLog().status).toBe(SyncStatus.FAILED);
  });

  it('pages through GET /bookings (limit 100) filtered by property and flattens attributes', async () => {
    const booking = (id: string, propertyId = 'chx-prop-1') => ({
      type: 'booking',
      id,
      attributes: { id, property_id: propertyId, status: 'new' },
    });
    const firstPage = Array.from({ length: 100 }, (_, i) => booking(`b-${i}`));
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: firstPage,
          meta: { page: 1, total: 102, limit: 100 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [booking('b-100'), booking('b-x', 'chx-other')],
          meta: { page: 2, total: 102, limit: 100 },
        }),
      );

    const bookings = await build().pullBookings(channel, {
      'filter[departure_date][gte]': '2026-10-25',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(firstUrl.origin + firstUrl.pathname).toBe(
      'https://app.channex.io/api/v1/bookings',
    );
    expect(Object.fromEntries(firstUrl.searchParams)).toEqual({
      'filter[property_id]': 'chx-prop-1',
      'filter[departure_date][gte]': '2026-10-25',
      'pagination[page]': '1',
      'pagination[limit]': '100',
    });
    expect(
      new URL(fetchMock.mock.calls[1][0] as string).searchParams.get(
        'pagination[page]',
      ),
    ).toBe('2');
    // The other property's booking is dropped even though the API returned it
    expect(bookings).toHaveLength(101);
    expect(bookings[100]).toEqual({
      id: 'b-100',
      property_id: 'chx-prop-1',
      status: 'new',
    });
  });

  it('reads single bookings / revisions and acks revisions on the documented endpoints', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: { type: 'booking', id: 'B-1', attributes: { status: 'new' } },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            type: 'booking_revision',
            id: 'R-1',
            attributes: { booking_id: 'B-1' },
          },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const service = build();

    await expect(service.getBooking(channel, 'B-1')).resolves.toEqual({
      id: 'B-1',
      status: 'new',
    });
    await expect(service.getBookingRevision(channel, 'R-1')).resolves.toEqual({
      id: 'R-1',
      booking_id: 'B-1',
    });
    await expect(
      service.ackBookingRevision(channel, 'R-1'),
    ).resolves.toBeUndefined();

    expect(
      fetchMock.mock.calls.map(
        ([url, init]) => `${(init as RequestInit).method} ${url as string}`,
      ),
    ).toEqual([
      'GET https://app.channex.io/api/v1/bookings/B-1',
      'GET https://app.channex.io/api/v1/booking_revisions/R-1',
      'POST https://app.channex.io/api/v1/booking_revisions/R-1/ack',
    ]);
  });

  it('reads the unacknowledged revision feed of the property, oldest first', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ data: [], meta: { total: 0 } }),
    );

    await build().pullBookingRevisionFeed(channel);

    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe('/api/v1/booking_revisions/feed');
    expect(url.searchParams.get('filter[property_id]')).toBe('chx-prop-1');
    expect(url.searchParams.get('order[inserted_at]')).toBe('asc');
  });

  it('refuses to call Channex without an API key or property id', async () => {
    const bare = { ...channel, credentials: {} } as OtaChannel;
    await expect(build().pullBookings(bare)).rejects.toThrow(
      'channexPropertyId',
    );
    await expect(build().getBooking(bare, 'B-1')).rejects.toThrow('API Key');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
