import {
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
import { Expense } from '../../finance/entities/expense.entity';

type PropertyRequest = RequestWithUser & {
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  params?: Record<string, unknown>;
  baseUrl?: string;
  method?: string;
  originalUrl?: string;
  url?: string;
};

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

    const requestedPropertyId = await this.extractPropertyId(request);
    if (!requestedPropertyId) {
      // Auto-inject propertyId if missing
      if (request.query) {
        request.query.propertyId = actorPropertyId;
      } else {
        request.query = { propertyId: actorPropertyId };
      }
      if (['POST', 'PUT', 'PATCH'].includes(request.method || '') && request.body) {
        request.body.propertyId = actorPropertyId;
      }
      return true;
    }

    if (actorPropertyId !== requestedPropertyId) {
      throw new ForbiddenException('You do not have access to this property');
    }
    return true;
  }

  private normalizeString(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const normalized = value.trim();
    return normalized.length > 0 ? normalized : undefined;
  }

  private async extractPropertyId(
    request: PropertyRequest,
  ): Promise<string | undefined> {
    const fromQuery = this.normalizeString(request.query?.propertyId);
    if (fromQuery) return fromQuery;

    const fromBody = this.normalizeString(request.body?.propertyId);
    if (fromBody) return fromBody;

    const fromParams = this.normalizeString(request.params?.propertyId);
    if (fromParams) return fromParams;

    const fromPropertyRoute =
      typeof request.baseUrl === 'string' &&
      request.baseUrl.includes('/properties')
        ? this.normalizeString(request.params?.id)
        : undefined;
    if (fromPropertyRoute) return fromPropertyRoute;

    return this.resolvePropertyIdFromOtaRoute(request);
  }

  private getRequestPath(request: PropertyRequest): string {
    return request.originalUrl || request.url || request.baseUrl || '';
  }

  private async resolvePropertyIdFromOtaRoute(
    request: PropertyRequest,
  ): Promise<string | undefined> {
    const path = this.getRequestPath(request);
    if (!path.includes('/ota/')) return undefined;

    const method = (request.method || '').toUpperCase();
    if (method === 'POST') {
      const channelId = this.normalizeString(request.body?.channelId);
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
    const channel = await this.dataSource.getRepository(OtaChannel).findOne({
      where: { id: channelId },
      select: ['id', 'propertyId'],
    });
    return channel?.propertyId || undefined;
  }

  private async resolveMappingPropertyId(
    mappingId: string,
  ): Promise<string | undefined> {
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
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const isUuid = (val: unknown): val is string => typeof val === 'string' && UUID_REGEX.test(val);

    // 1. Validate route params 'id' based on the path context
    if (isUuid(request.params?.id)) {
      const path = this.getRequestPath(request);
      if (path.includes('/rooms/types/')) {
        const isValid = await this.validateRoomType(request.params.id, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Room Type');
      } else if (path.includes('/rooms/')) {
        const isValid = await this.validateRoom(request.params.id, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Room');
      } else if (path.includes('/bookings/')) {
        const isValid = await this.validateBooking(request.params.id, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Booking');
      } else if (path.includes('/guests/')) {
        const isValid = await this.validateGuest(request.params.id, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Guest');
      } else if (path.includes('/tasks/')) {
        const isValid = await this.validateTask(request.params.id, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Task');
      } else if (path.includes('/services/')) {
        const isValid = await this.validateService(request.params.id, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Service');
      } else if (path.includes('/finance/expenses/')) {
        const isValid = await this.validateExpense(request.params.id, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Expense');
      }
    }

    // 2. Validate generic ID fields in body/query/params
    const sources = [request.params, request.query, request.body];
    for (const source of sources) {
      if (!source) continue;

      if (isUuid(source.roomTypeId)) {
        const isValid = await this.validateRoomType(source.roomTypeId, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Room Type');
      }

      if (isUuid(source.roomId)) {
        const isValid = await this.validateRoom(source.roomId, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Room');
      }

      if (isUuid(source.bookingId)) {
        const isValid = await this.validateBooking(source.bookingId, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Booking');
      }

      if (isUuid(source.guestId)) {
        const isValid = await this.validateGuest(source.guestId, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Guest');
      }

      if (isUuid(source.taskId)) {
        const isValid = await this.validateTask(source.taskId, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Task');
      }

      if (isUuid(source.serviceId)) {
        const isValid = await this.validateService(source.serviceId, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Service');
      }

      if (isUuid(source.expenseId)) {
        const isValid = await this.validateExpense(source.expenseId, actorPropertyId);
        if (!isValid) throw new ForbiddenException('You do not have access to this Expense');
      }
    }
  }

  private async validateRoomType(id: string, propertyId: string): Promise<boolean> {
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
    return room && room.roomType ? room.roomType.propertyId === propertyId : false;
  }

  private async validateBooking(id: string, propertyId: string): Promise<boolean> {
    const booking = await this.dataSource.getRepository(Booking).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!booking;
  }

  private async validateGuest(id: string, propertyId: string): Promise<boolean> {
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

  private async validateService(id: string, propertyId: string): Promise<boolean> {
    const service = await this.dataSource.getRepository(Service).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!service;
  }

  private async validateExpense(id: string, propertyId: string): Promise<boolean> {
    const expense = await this.dataSource.getRepository(Expense).findOne({
      where: { id, propertyId },
      select: ['id'],
    });
    return !!expense;
  }
}
