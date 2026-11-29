import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ROLE } from '../../user/enum/role';
import { User } from '../../user/entities/user.entity';
import { RequestWithUser } from '../../common/interfaces/request-with-user.interface';
import { OtaChannel } from '../../ota/entities/ota-channel.entity';
import { OtaMapping } from '../../ota/entities/ota-mapping.entity';
import { RoomType } from '../../room/entities/room-type.entity';
import { Room } from '../../room/entities/room.entity';
import { Booking } from '../../booking/entities/booking.entity';
import { Guest } from '../../guest/entities/guest.entity';
import { Task } from '../../task/entities/task.entity';
import { Service } from '../../booking/entities/service.entity';
import { ServiceUsage } from '../../booking/entities/service-usage.entity';
import { Expense } from '../../finance/entities/expense.entity';

type PropertyRequest = RequestWithUser & {
  query?: Record<string, unknown>;
  body?: unknown;
  params?: Record<string, unknown>;
  baseUrl?: string;
  method?: string;
  originalUrl?: string;
  url?: string;
  route?: { path?: unknown };
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Ids the guard checks must be canonical UUIDs. Postgres also accepts other spellings (no hyphens,
 * braces, upper case …) that the regex would not recognise, so anything else present is refused
 * instead of being skipped — a skipped id would reach the service unchecked.
 */
const assertCheckableId = (value: unknown, field: string): value is string => {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string' && value.trim() === '') return false;
  if (typeof value === 'string' && UUID_REGEX.test(value)) return true;
  throw new BadRequestException(`${field} must be a UUID`);
};

const toArray = (value: unknown): unknown[] =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? value
      : [value];

/**
 * Tenant isolation for property-scoped routes. For non-admins:
 *  - every propertyId found in query, body and params (and /properties/:id) must be the actor's own,
 *  - referenced sub-resources (rooms, bookings, …) must belong to the actor's property,
 *  - the actor's propertyId is then forced into req.query (and the body of writes), so controllers
 *    reading @Query('propertyId') / dto.propertyId are always scoped.
 * System admins pass through unchanged.
 */
@Injectable()
export class PropertyAccessGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PropertyRequest>();
    const user = request.user;
    if (!user) return false;
    if (user.role === ROLE.ADMIN) return true;

    const actorPropertyId = await this.resolveActorPropertyId(request);
    if (!actorPropertyId) {
      throw new ForbiddenException('User is not assigned to any property');
    }

    // Validate cross-tenant sub-resources
    await this.validateRequestSubResources(request, actorPropertyId);

    const requestedPropertyIds =
      await this.collectRequestedPropertyIds(request);
    if (requestedPropertyIds.some((id) => id !== actorPropertyId)) {
      throw new ForbiddenException('You do not have access to this property');
    }

    this.pinPropertyId(request, actorPropertyId);
    return true;
  }

  /**
   * Express 5 exposes req.query through a getter that re-parses the URL on every access, so
   * assigning to it is silently lost: shadow it with an own property instead.
   */
  private pinPropertyId(request: PropertyRequest, propertyId: string) {
    const query = {
      ...(isPlainObject(request.query) ? request.query : {}),
      propertyId,
    };
    Object.defineProperty(request, 'query', {
      value: query,
      writable: true,
      enumerable: true,
      configurable: true,
    });

    if (BODY_METHODS.has((request.method || '').toUpperCase())) {
      if (request.body === undefined || request.body === null) {
        request.body = { propertyId };
      } else if (isPlainObject(request.body)) {
        request.body.propertyId = propertyId;
      }
    }
  }

  private async collectRequestedPropertyIds(
    request: PropertyRequest,
  ): Promise<string[]> {
    const candidates: unknown[] = [
      ...toArray(request.query?.propertyId),
      ...toArray(request.params?.propertyId),
    ];

    const body = request.body;
    if (isPlainObject(body)) {
      candidates.push(...toArray(body.propertyId));
    } else if (Array.isArray(body)) {
      for (const item of body) {
        if (isPlainObject(item)) candidates.push(...toArray(item.propertyId));
      }
    }

    if (this.isPropertyResourceRoute(request)) {
      candidates.push(...toArray(request.params?.id));
    }

    const ids: string[] = [];
    for (const candidate of candidates) {
      if (typeof candidate !== 'string') {
        throw new ForbiddenException('You do not have access to this property');
      }
      const trimmed = candidate.trim();
      if (trimmed) ids.push(trimmed);
    }

    const fromOta = await this.resolvePropertyIdFromOtaRoute(request);
    if (fromOta) ids.push(fromOta);

    return ids;
  }

  /** /properties/:id and its sub-routes, where :id is the property itself. */
  private isPropertyResourceRoute(request: PropertyRequest): boolean {
    return /^(\/api)?\/properties\/[^/]+/.test(this.getRoutePattern(request));
  }

  private normalizeString(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const normalized = value.trim();
    return normalized.length > 0 ? normalized : undefined;
  }

  private getRequestPath(request: PropertyRequest): string {
    return request.originalUrl || request.url || request.baseUrl || '';
  }

  /** The matched route pattern (e.g. /api/bookings/service-usages/:id), else the URL path. */
  private getRoutePattern(request: PropertyRequest): string {
    const routePath = request.route?.path;
    if (typeof routePath === 'string') return routePath;
    return this.getRequestPath(request).split('?')[0];
  }

  private async resolvePropertyIdFromOtaRoute(
    request: PropertyRequest,
  ): Promise<string | undefined> {
    const path = this.getRequestPath(request);
    if (!path.includes('/ota/')) return undefined;

    const method = (request.method || '').toUpperCase();
    if (method === 'POST' && isPlainObject(request.body)) {
      const channelId = this.normalizeString(request.body.channelId);
      if (channelId) {
        return this.resolveChannelPropertyId(channelId);
      }
    }

    const resourceId = this.normalizeString(request.params?.id);
    if (!resourceId) return undefined;

    if (path.includes('/ota/mappings/')) {
      return this.resolveMappingPropertyId(resourceId);
    }
    if (path.includes('/ota/channels/')) {
      return this.resolveChannelPropertyId(resourceId);
    }

    return undefined;
  }

  private async resolveChannelPropertyId(
    channelId: string,
  ): Promise<string | undefined> {
    if (!UUID_REGEX.test(channelId)) return undefined;
    const channel = await this.dataSource.getRepository(OtaChannel).findOne({
      where: { id: channelId },
      select: ['id', 'propertyId'],
    });
    return channel?.propertyId || undefined;
  }

  private async resolveMappingPropertyId(
    mappingId: string,
  ): Promise<string | undefined> {
    if (!UUID_REGEX.test(mappingId)) return undefined;
    const row = await this.dataSource
      .getRepository(OtaMapping)
      .createQueryBuilder('mapping')
      .innerJoin('mapping.channel', 'channel')
      .select('channel.propertyId', 'propertyId')
      .where('mapping.id = :id', { id: mappingId })
      .getRawOne<{ propertyId?: string }>();

    return row?.propertyId || undefined;
  }

  private async resolveActorPropertyId(
    request: PropertyRequest,
  ): Promise<string | undefined> {
    if (request.user.propertyId) {
      return request.user.propertyId;
    }

    const actor = await this.dataSource.getRepository(User).findOne({
      where: { id: request.user.id },
      select: ['id', 'propertyId'],
    });
    if (!actor) {
      throw new ForbiddenException('User not found');
    }
    request.user.propertyId = actor.propertyId ?? undefined;
    return actor.propertyId ?? undefined;
  }

  private async validateRequestSubResources(
    request: PropertyRequest,
    actorPropertyId: string,
  ): Promise<void> {
    const params = request.params ?? {};

    // 1. Validate the route param 'id' as the resource the route is about (most specific first)
    if (params.id !== undefined) {
      const routePath = this.getRoutePattern(request);
      const routeChecks: Array<
        [RegExp, (id: string, propertyId: string) => Promise<boolean>, string]
      > = [
        [
          /^(\/api)?\/rooms\/types\/[^/]+/,
          (i, p) => this.validateRoomType(i, p),
          'Room Type',
        ],
        [/^(\/api)?\/rooms\/[^/]+/, (i, p) => this.validateRoom(i, p), 'Room'],
        [
          /^(\/api)?\/bookings\/service-usages\/[^/]+/,
          (i, p) => this.validateServiceUsage(i, p),
          'Service Usage',
        ],
        [
          /^(\/api)?\/bookings\/[^/]+/,
          (i, p) => this.validateBooking(i, p),
          'Booking',
        ],
        [
          /^(\/api)?\/guests\/[^/]+/,
          (i, p) => this.validateGuest(i, p),
          'Guest',
        ],
        [/^(\/api)?\/tasks\/[^/]+/, (i, p) => this.validateTask(i, p), 'Task'],
        [
          /^(\/api)?\/services\/[^/]+/,
          (i, p) => this.validateService(i, p),
          'Service',
        ],
        [
          /^(\/api)?\/finance\/expenses\/[^/]+/,
          (i, p) => this.validateExpense(i, p),
          'Expense',
        ],
      ];
      const match = routeChecks.find(([pattern]) => pattern.test(routePath));
      if (match && assertCheckableId(params.id, 'id')) {
        const [, validate, label] = match;
        if (!(await validate(params.id, actorPropertyId))) {
          throw new ForbiddenException(
            `You do not have access to this ${label}`,
          );
        }
      }
    }

    // 2. Validate generic ID fields in body/query/params (single values or repeated query params)
    const checks: Array<
      [string, (id: string, propertyId: string) => Promise<boolean>, string]
    > = [
      ['roomTypeId', (id, pid) => this.validateRoomType(id, pid), 'Room Type'],
      ['roomId', (id, pid) => this.validateRoom(id, pid), 'Room'],
      ['bookingId', (id, pid) => this.validateBooking(id, pid), 'Booking'],
      ['guestId', (id, pid) => this.validateGuest(id, pid), 'Guest'],
      ['taskId', (id, pid) => this.validateTask(id, pid), 'Task'],
      ['serviceId', (id, pid) => this.validateService(id, pid), 'Service'],
      ['expenseId', (id, pid) => this.validateExpense(id, pid), 'Expense'],
    ];
    const sources = [request.params, request.query, request.body].filter(
      isPlainObject,
    );
    for (const source of sources) {
      for (const [key, validate, label] of checks) {
        for (const value of toArray(source[key])) {
          if (!assertCheckableId(value, key)) continue;
          if (!(await validate(value, actorPropertyId))) {
            throw new ForbiddenException(
              `You do not have access to this ${label}`,
            );
          }
        }
      }
    }
  }

  private async validateRoomType(
    id: string,
    propertyId: string,
  ): Promise<boolean> {
    const roomType = await this.dataSource.getRepository(RoomType).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!roomType;
  }

  private async validateRoom(id: string, propertyId: string): Promise<boolean> {
    const room = await this.dataSource.getRepository(Room).findOne({
      where: { id },
      relations: ['roomType'],
      select: {
        id: true,
        roomTypeId: true,
        roomType: { id: true, propertyId: true } as any,
      },
    });
    return room && room.roomType
      ? room.roomType.propertyId === propertyId
      : false;
  }

  private async validateBooking(
    id: string,
    propertyId: string,
  ): Promise<boolean> {
    const booking = await this.dataSource.getRepository(Booking).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!booking;
  }

  private async validateGuest(
    id: string,
    propertyId: string,
  ): Promise<boolean> {
    const guest = await this.dataSource.getRepository(Guest).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!guest;
  }

  private async validateTask(id: string, propertyId: string): Promise<boolean> {
    const task = await this.dataSource.getRepository(Task).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!task;
  }

  private async validateService(
    id: string,
    propertyId: string,
  ): Promise<boolean> {
    const service = await this.dataSource.getRepository(Service).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!service;
  }

  private async validateServiceUsage(
    id: string,
    propertyId: string,
  ): Promise<boolean> {
    const row = await this.dataSource
      .getRepository(ServiceUsage)
      .createQueryBuilder('usage')
      .innerJoin('usage.booking', 'booking')
      .select('booking.propertyId', 'propertyId')
      .where('usage.id = :id', { id })
      .getRawOne<{ propertyId?: string }>();
    return row?.propertyId === propertyId;
  }

  private async validateExpense(
    id: string,
    propertyId: string,
  ): Promise<boolean> {
    const expense = await this.dataSource.getRepository(Expense).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!expense;
  }
}
