import { BadRequestException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import {
  countNights,
  startOfVnDay,
  toVnDateKey,
} from '../common/utils/date.util';
import { Room, RoomStatus } from '../room/entities/room.entity';
import { BookingStatus } from './entities/booking.entity';
import { BookingRoom } from './entities/booking-room.entity';
import { addDaysToKey, diffDateKeys } from './booking-helpers';

/**
 * Single source of truth for room availability (staff bookings, booking edits, the public
 * website and OTA). Two stays overlap when existing.checkIn < new.checkOut AND
 * existing.checkOut > new.checkIn. CANCELLED / NO_SHOW bookings release their rooms;
 * CHECKED_OUT bookings keep blocking up to their (possibly shortened) checkOut.
 */
export const NON_BLOCKING_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];

/** Rooms that are never sold to guests (website / OTA), whatever the dates. */
export const OUT_OF_SERVICE_ROOM_STATUSES: RoomStatus[] = [
  RoomStatus.MAINTENANCE,
  RoomStatus.BLOCKED,
];

export type LockedRoom = Pick<
  Room,
  'id' | 'roomTypeId' | 'roomNumber' | 'status'
>;

/**
 * SELECT … FOR UPDATE on the property's rooms (filtered by ids and/or room type), in id order so
 * concurrent callers can't deadlock. Must run inside a transaction. Rooms that belong to another
 * property are simply not returned, so callers compare the result with what they asked for.
 */
export async function lockPropertyRooms(
  manager: EntityManager,
  propertyId: string,
  filter: { roomIds?: string[]; roomTypeId?: string },
): Promise<LockedRoom[]> {
  if (filter.roomIds && filter.roomIds.length === 0) return [];
  const qb = manager
    .createQueryBuilder(Room, 'room')
    .select(['room.id', 'room.roomTypeId', 'room.roomNumber', 'room.status'])
    .where(
      'room.roomTypeId IN (SELECT rt.id FROM room_types rt WHERE rt."propertyId" = :propertyId)',
      {
        propertyId,
      },
    )
    .orderBy('room.id', 'ASC')
    .setLock('pessimistic_write');
  if (filter.roomIds)
    qb.andWhere('room.id IN (:...roomIds)', { roomIds: filter.roomIds });
  if (filter.roomTypeId)
    qb.andWhere('room.roomTypeId = :roomTypeId', {
      roomTypeId: filter.roomTypeId,
    });
  return qb.getMany();
}

export async function findBusyRoomIds(
  manager: EntityManager,
  roomIds: string[],
  checkIn: Date,
  checkOut: Date,
  excludeBookingId?: string,
): Promise<Set<string>> {
  if (roomIds.length === 0) return new Set();
  const qb = manager
    .createQueryBuilder(BookingRoom, 'br')
    .innerJoin('br.booking', 'b')
    .select('br.roomId', 'roomId')
    .distinct(true)
    .where('br.roomId IN (:...roomIds)', { roomIds })
    .andWhere('b.status NOT IN (:...released)', {
      released: NON_BLOCKING_BOOKING_STATUSES,
    })
    .andWhere('b.checkIn < :checkOut', { checkOut })
    .andWhere('b.checkOut > :checkIn', { checkIn });
  if (excludeBookingId)
    qb.andWhere('b.id <> :excludeBookingId', { excludeBookingId });
  const rows = await qb.getRawMany<{ roomId: string }>();
  return new Set(rows.map((row) => row.roomId));
}

/** Throws 400 naming the rooms that already have an overlapping booking. Lock the rooms first. */
export async function assertRoomsAvailable(
  manager: EntityManager,
  roomIds: string[],
  checkIn: Date,
  checkOut: Date,
  excludeBookingId?: string,
): Promise<void> {
  const busy = await findBusyRoomIds(
    manager,
    roomIds,
    checkIn,
    checkOut,
    excludeBookingId,
  );
  if (busy.size === 0) return;
  const rooms = await manager.find(Room, {
    where: { id: In([...busy]) },
    select: ['id', 'roomNumber'],
  });
  const labels = rooms.map((room) => room.roomNumber).filter(Boolean);
  throw new BadRequestException(
    labels.length
      ? `Room ${labels.join(', ')} is already booked for the selected dates.`
      : 'One or more selected rooms are already booked for the selected dates.',
  );
}

/**
 * Locks the sellable rooms of a room type and returns up to `count` of them that are free for
 * the stay (lowest room numbers first). Must run inside a transaction.
 */
export async function pickFreeRooms(
  manager: EntityManager,
  propertyId: string,
  roomTypeId: string,
  checkIn: Date,
  checkOut: Date,
  options: { count?: number; excludeBookingId?: string } = {},
): Promise<LockedRoom[]> {
  const rooms = (
    await lockPropertyRooms(manager, propertyId, { roomTypeId })
  ).filter((room) => !OUT_OF_SERVICE_ROOM_STATUSES.includes(room.status));
  const busy = await findBusyRoomIds(
    manager,
    rooms.map((room) => room.id),
    checkIn,
    checkOut,
    options.excludeBookingId,
  );
  return rooms
    .filter((room) => !busy.has(room.id))
    .sort((a, b) =>
      a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }),
    )
    .slice(0, options.count ?? 1);
}

/**
 * Distinct booked rooms per Vietnam calendar night for `roomIds`, for every night in
 * [fromKey, toKey] (inclusive). A stay occupies the nights from its check-in date onwards
 * (countNights of them), so multi-room bookings count once per room.
 */
export async function countBookedRoomsByNight(
  manager: EntityManager,
  roomIds: string[],
  fromKey: string,
  toKey: string,
): Promise<Map<string, number>> {
  const occupied = new Map<string, Set<string>>();
  for (let i = 0; i <= diffDateKeys(fromKey, toKey); i++)
    occupied.set(addDaysToKey(fromKey, i), new Set());

  if (roomIds.length > 0) {
    const rows = await manager
      .createQueryBuilder(BookingRoom, 'br')
      .innerJoin('br.booking', 'b')
      .select('br.roomId', 'roomId')
      .addSelect('b.checkIn', 'checkIn')
      .addSelect('b.checkOut', 'checkOut')
      .where('br.roomId IN (:...roomIds)', { roomIds })
      .andWhere('b.status NOT IN (:...released)', {
        released: NON_BLOCKING_BOOKING_STATUSES,
      })
      .andWhere('b.checkIn < :windowEnd', {
        windowEnd: startOfVnDay(addDaysToKey(toKey, 1)),
      })
      .andWhere('b.checkOut > :windowStart', {
        windowStart: startOfVnDay(fromKey),
      })
      .getRawMany<{ roomId: string; checkIn: Date; checkOut: Date }>();

    for (const row of rows) {
      const firstNight = toVnDateKey(row.checkIn);
      const nights = countNights(row.checkIn, row.checkOut);
      for (let i = 0; i < nights; i++) {
        occupied.get(addDaysToKey(firstNight, i))?.add(row.roomId);
      }
    }
  }

  return new Map([...occupied].map(([key, rooms]) => [key, rooms.size]));
}
