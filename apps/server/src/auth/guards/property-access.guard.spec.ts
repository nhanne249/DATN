import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ROLE } from '../../user/enum/role';
import { User } from '../../user/entities/user.entity';
import { OtaChannel } from '../../ota/entities/ota-channel.entity';
import { OtaMapping } from '../../ota/entities/ota-mapping.entity';
import { Booking } from '../../booking/entities/booking.entity';
import { ServiceUsage } from '../../booking/entities/service-usage.entity';
import { PropertyAccessGuard } from './property-access.guard';

const PROPERTY_1 = '11111111-1111-4111-8111-111111111111';
const PROPERTY_2 = '22222222-2222-4222-8222-222222222222';
const CHANNEL_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHANNEL_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USAGE_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** Mimics Express 5, where req.query is a prototype getter that re-parses the URL on each access. */
function expressLikeRequest(url: string, extra: Record<string, unknown> = {}) {
  const proto = {
    get query() {
      const search = new URL(url, 'http://localhost').searchParams;
      return Object.fromEntries(search.entries());
    },
  };
  return Object.assign(Object.create(proto), {
    originalUrl: url,
    url,
    ...extra,
  }) as Record<string, any>;
}

describe('PropertyAccessGuard', () => {
  const userRepo = {
    findOne: jest.fn(),
  };
  const channelRepo = {
    findOne: jest.fn(),
  };
  const mappingQb = {
    innerJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getRawOne: jest.fn(),
  };
  const mappingRepo = {
    createQueryBuilder: jest.fn(() => mappingQb),
  };
  const usageQb = {
    innerJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getRawOne: jest.fn(),
  };
  const usageRepo = {
    createQueryBuilder: jest.fn(() => usageQb),
  };
  const bookingRepo = {
    findOne: jest.fn(),
  };

  const dataSource = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === User) return userRepo;
      if (entity === OtaChannel) return channelRepo;
      if (entity === OtaMapping) return mappingRepo;
      if (entity === ServiceUsage) return usageRepo;
      if (entity === Booking) return bookingRepo;
      return {};
    }),
  } as unknown as DataSource;

  const guard = new PropertyAccessGuard(dataSource);

  const createContext = (request: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    }) as ExecutionContext;

  const staff = {
    id: 'user-1',
    role: ROLE.INTERNAL_USER,
    propertyId: PROPERTY_1,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('allows access when propertyId in query matches user property', async () => {
    const request = expressLikeRequest(
      `/api/bookings?propertyId=${PROPERTY_1}`,
      { user: staff, method: 'GET' },
    );

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(request.query.propertyId).toBe(PROPERTY_1);
  });

  it('injects the actor property into an Express 5 getter-based query when missing', async () => {
    const request = expressLikeRequest('/api/bookings?status=confirmed', {
      user: staff,
      method: 'GET',
    });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(request.query).toEqual({
      status: 'confirmed',
      propertyId: PROPERTY_1,
    });
    // stays pinned on subsequent reads (the getter would otherwise re-parse the URL)
    expect(request.query.propertyId).toBe(PROPERTY_1);
  });

  it('treats an empty propertyId as missing and pins the actor property', async () => {
    const request = expressLikeRequest('/api/bookings?propertyId=', {
      user: staff,
      method: 'GET',
    });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(request.query.propertyId).toBe(PROPERTY_1);
  });

  it('blocks a query propertyId of another property', async () => {
    const request = expressLikeRequest(
      `/api/bookings?propertyId=${PROPERTY_2}`,
      { user: staff, method: 'GET' },
    );

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks a foreign body propertyId even when the query propertyId is the actor own', async () => {
    const request = expressLikeRequest(`/api/guests?propertyId=${PROPERTY_1}`, {
      user: staff,
      method: 'POST',
      body: { name: 'x', propertyId: PROPERTY_2 },
    });

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks a non-string propertyId in the body', async () => {
    const request = expressLikeRequest('/api/guests', {
      user: staff,
      method: 'POST',
      body: { propertyId: { $ne: null } },
    });

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('forces the actor property into the body of writes', async () => {
    const request = expressLikeRequest('/api/guests', {
      user: staff,
      method: 'POST',
      body: { name: 'Guest' },
    });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(request.body).toEqual({ name: 'Guest', propertyId: PROPERTY_1 });
  });

  it('blocks /properties/:id of another property (route path based)', async () => {
    const request = expressLikeRequest(
      `/api/properties/${PROPERTY_2}/settings`,
      {
        user: staff,
        method: 'GET',
        route: { path: '/api/properties/:id/settings' },
        params: { id: PROPERTY_2 },
      },
    );

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows /properties/:id of the actor own property', async () => {
    const request = expressLikeRequest(`/api/properties/${PROPERTY_1}`, {
      user: staff,
      method: 'PATCH',
      route: { path: '/api/properties/:id' },
      params: { id: PROPERTY_1 },
      body: { name: 'Renamed' },
    });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
  });

  it('lets a system admin through without rewriting the request', async () => {
    const request = expressLikeRequest(
      `/api/bookings?propertyId=${PROPERTY_2}`,
      {
        user: { id: 'admin-1', role: ROLE.ADMIN },
        method: 'GET',
      },
    );

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(Object.prototype.hasOwnProperty.call(request, 'query')).toBe(false);
    expect(request.query.propertyId).toBe(PROPERTY_2);
  });

  it('blocks cross-property access from ota channel resource id', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: CHANNEL_2,
      propertyId: PROPERTY_2,
    });
    const request = expressLikeRequest(`/api/ota/channels/${CHANNEL_2}`, {
      user: staff,
      method: 'GET',
      params: { id: CHANNEL_2 },
    });

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('resolves property from POST /ota/mappings channelId in body', async () => {
    channelRepo.findOne.mockResolvedValue({
      id: CHANNEL_1,
      propertyId: PROPERTY_1,
    });
    const request = expressLikeRequest('/api/ota/mappings', {
      user: staff,
      method: 'POST',
      body: { channelId: CHANNEL_1 },
    });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
  });

  it('validates /bookings/service-usages/:id as a service usage, not a booking', async () => {
    usageQb.getRawOne.mockResolvedValue({ propertyId: PROPERTY_1 });
    const request = expressLikeRequest(
      `/api/bookings/service-usages/${USAGE_1}`,
      {
        user: staff,
        method: 'PATCH',
        route: { path: '/api/bookings/service-usages/:id' },
        params: { id: USAGE_1 },
        body: { quantity: 2 },
      },
    );

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(usageQb.where).toHaveBeenCalledWith('usage.id = :id', {
      id: USAGE_1,
    });
    expect(bookingRepo.findOne).not.toHaveBeenCalled();
  });

  it('blocks a service usage of another property', async () => {
    usageQb.getRawOne.mockResolvedValue({ propertyId: PROPERTY_2 });
    const request = expressLikeRequest(
      `/api/bookings/service-usages/${USAGE_1}`,
      {
        user: staff,
        method: 'DELETE',
        route: { path: '/api/bookings/service-usages/:id' },
        params: { id: USAGE_1 },
      },
    );

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('loads the actor property from the database when the token has none', async () => {
    userRepo.findOne.mockResolvedValue({
      id: 'user-1',
      propertyId: PROPERTY_1,
    });
    const request = expressLikeRequest('/api/bookings', {
      user: { id: 'user-1', role: ROLE.INTERNAL_USER },
      method: 'GET',
    });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(request.query.propertyId).toBe(PROPERTY_1);
  });

  describe('non-canonical ids (Postgres accepts them, the checks would skip them)', () => {
    const hyphenless = PROPERTY_2.replace(/-/g, '');

    it('refuses a route :id that is not a canonical UUID', async () => {
      const request = expressLikeRequest(`/api/tasks/${hyphenless}`, {
        user: staff,
        method: 'DELETE',
        route: { path: '/api/tasks/:id' },
        params: { id: hyphenless },
      });

      await expect(
        guard.canActivate(createContext(request)),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses a braced id in a checked body field', async () => {
      const request = expressLikeRequest('/api/tasks', {
        user: staff,
        method: 'POST',
        route: { path: '/api/tasks' },
        params: {},
        body: { title: 'x', bookingId: `{${PROPERTY_2}}` },
      });

      await expect(guard.canActivate(createContext(request))).rejects.toThrow(
        'bookingId must be a UUID',
      );
      expect(bookingRepo.findOne).not.toHaveBeenCalled();
    });

    it('still ignores empty / absent ids and routes without a resource check', async () => {
      const request = expressLikeRequest('/api/rooms/types', {
        user: staff,
        method: 'GET',
        route: { path: '/api/rooms/types' },
        params: {},
        body: { roomId: '' },
      });

      await expect(guard.canActivate(createContext(request))).resolves.toBe(
        true,
      );
    });
  });
});
