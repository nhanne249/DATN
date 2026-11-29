import { BadRequestException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import {
  countNights,
  startOfVnDay,
  toVnDateKey,
} from '../common/utils/date.util';
import { Room, RoomStatus } from '../room/entities/room.entity';
import { Task, TaskStatus, TaskType } from '../task/entities/task.entity';
import { Booking, BookingStatus } from './entities/booking.entity';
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

// ===== Room status (front desk / housekeeping) =====
//
// CHECKED_IN bookings keep their rooms OCCUPIED; checkout (or moving the guest out) turns a room
// CLEANING with a HOUSEKEEPING task, and completing that task makes it AVAILABLE again.

const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  [RoomStatus.AVAILABLE]: 'available',
  [RoomStatus.OCCUPIED]: 'occupied',
  [RoomStatus.CLEANING]: 'being cleaned',
  [RoomStatus.MAINTENANCE]: 'under maintenance',
  [RoomStatus.BLOCKED]: 'blocked',
};

/** Statuses a checked-in guest can be moved into. */
const MOVE_IN_ROOM_STATUSES: RoomStatus[] = [
  RoomStatus.AVAILABLE,
  RoomStatus.CLEANING,
];

/** roomId → bookingCode of the CHECKED_IN booking (other than `excludeBookingId`) holding it. */
export async function findCheckedInRoomHolders(
  manager: EntityManager,
  roomIds: string[],
  excludeBookingId?: string,
): Promise<Map<string, string>> {
  if (roomIds.length === 0) return new Map();
  const qb = manager
    .createQueryBuilder(BookingRoom, 'br')
    .innerJoin('br.booking', 'b')
    .select('br.roomId', 'roomId')
    .addSelect('b.bookingCode', 'bookingCode')
    .where('br.roomId IN (:...roomIds)', { roomIds })
    .andWhere('b.status = :checkedIn', {
      checkedIn: BookingStatus.CHECKED_IN,
    });
  if (excludeBookingId)
    qb.andWhere('b.id <> :excludeBookingId', { excludeBookingId });
  const rows = await qb.getRawMany<{ roomId: string; bookingCode: string }>();
  return new Map(rows.map((row) => [row.roomId, row.bookingCode]));
}

/**
 * Puts a guest into rooms: they become OCCUPIED. Check-in refuses MAINTENANCE / BLOCKED rooms;
 * moving a checked-in guest (`move`) only accepts AVAILABLE / CLEANING rooms. Either way a room
 * still held by another CHECKED_IN booking is refused. Locks the rooms.
 */
export async function occupyRooms(
  manager: EntityManager,
  propertyId: string,
  roomIds: string[],
  options: { bookingId?: string; move?: boolean } = {},
): Promise<void> {
  if (roomIds.length === 0) return;
  const rooms = await lockPropertyRooms(manager, propertyId, { roomIds });
  if (rooms.length !== new Set(roomIds).size) {
    throw new BadRequestException('Room not found in this property');
  }
  const unusable = rooms.find((room) =>
    options.move
      ? !MOVE_IN_ROOM_STATUSES.includes(room.status)
      : OUT_OF_SERVICE_ROOM_STATUSES.includes(room.status),
  );
  if (unusable) {
    const label = ROOM_STATUS_LABEL[unusable.status] ?? unusable.status;
    throw new BadRequestException(
      options.move
        ? `Cannot move the guest to room ${unusable.roomNumber}: it is ${label}. Pick an available room or one being cleaned.`
        : `Cannot check in: room ${unusable.roomNumber} is ${label}.`,
    );
  }
  const holders = await findCheckedInRoomHolders(
    manager,
    roomIds,
    options.bookingId,
  );
  const held = rooms.find((room) => holders.has(room.id));
  if (held) {
    throw new BadRequestException(
      `Room ${held.roomNumber} is still occupied by checked-in booking ${holders.get(held.id)}; check that guest out first.`,
    );
  }
  await manager.update(
    Room,
    { id: In(rooms.map((room) => room.id)) },
    { status: RoomStatus.OCCUPIED },
  );
}

/** Room ids among `roomIds` that still have a PENDING / IN_PROGRESS housekeeping task. */
async function findRoomsAwaitingCleaning(
  manager: EntityManager,
  roomIds: string[],
): Promise<Set<string>> {
  if (roomIds.length === 0) return new Set();
  const rows = await manager
    .createQueryBuilder(Task, 't')
    .select('t.roomId', 'roomId')
    .distinct(true)
    .where('t.roomId IN (:...roomIds)', { roomIds })
    .andWhere('t.type = :type', { type: TaskType.HOUSEKEEPING })
    .andWhere('t.status <> :done', { done: TaskStatus.COMPLETED })
    .getRawMany<{ roomId: string }>();
  return new Set(rows.map((row) => row.roomId));
}

/**
 * Undo of a check-in: OCCUPIED rooms no other CHECKED_IN booking holds go back to AVAILABLE — or to
 * CLEANING when a housekeeping task for them is still open (the guest was let into a dirty room).
 */
export async function releaseRooms(
  manager: EntityManager,
  propertyId: string,
  roomIds: string[],
  bookingId: string,
): Promise<void> {
  if (roomIds.length === 0) return;
  const rooms = await lockPropertyRooms(manager, propertyId, { roomIds });
  const holders = await findCheckedInRoomHolders(manager, roomIds, bookingId);
  const freed = rooms
    .filter(
      (room) => room.status === RoomStatus.OCCUPIED && !holders.has(room.id),
    )
    .map((room) => room.id);
  if (freed.length === 0) return;
  const dirty = await findRoomsAwaitingCleaning(manager, freed);
  const clean = freed.filter((id) => !dirty.has(id));
  if (dirty.size > 0)
    await manager.update(
      Room,
      { id: In([...dirty]) },
      { status: RoomStatus.CLEANING },
    );
  if (clean.length > 0)
    await manager.update(
      Room,
      { id: In(clean) },
      { status: RoomStatus.AVAILABLE },
    );
}

/**
 * The guest left the rooms (checkout or moved to another room): one PENDING HOUSEKEEPING task per
 * room, and the rooms become CLEANING — except MAINTENANCE / BLOCKED rooms (they keep their status)
 * and rooms another CHECKED_IN booking still holds. Locks the rooms.
 */
export async function vacateRooms(
  manager: EntityManager,
  booking: Pick<Booking, 'id' | 'propertyId' | 'bookingCode'>,
  roomIds: string[],
  reason: 'checkout' | 'move' = 'checkout',
): Promise<void> {
  if (roomIds.length === 0) return;
  const rooms = await lockPropertyRooms(manager, booking.propertyId, {
    roomIds,
  });
  const holders = await findCheckedInRoomHolders(manager, roomIds, booking.id);
  const toClean = rooms
    .filter(
      (room) =>
        !OUT_OF_SERVICE_ROOM_STATUSES.includes(room.status) &&
        !holders.has(room.id),
    )
    .map((room) => room.id);
  if (toClean.length > 0)
    await manager.update(
      Room,
      { id: In(toClean) },
      { status: RoomStatus.CLEANING },
    );
  if (rooms.length === 0) return;
  const after = reason === 'checkout' ? 'trả phòng' : 'đổi phòng';
  await manager.save(
    rooms.map((room) =>
      manager.create(Task, {
        title: `Dọn phòng ${room.roomNumber} sau ${after}`,
        description: `Đơn ${booking.bookingCode}`,
        type: TaskType.HOUSEKEEPING,
        status: TaskStatus.PENDING,
        roomId: room.id,
        bookingId: booking.id,
        propertyId: booking.propertyId,
      }),
    ),
  );
}

/**
 * A housekeeping task was completed (and saved): a CLEANING room becomes AVAILABLE once no
 * CHECKED_IN booking holds it and no other housekeeping task for it is still open.
 */
export async function markRoomCleaned(
  manager: EntityManager,
  propertyId: string,
  roomId: string,
): Promise<void> {
  const [room] = await lockPropertyRooms(manager, propertyId, {
    roomIds: [roomId],
  });
  if (room?.status !== RoomStatus.CLEANING) return;
  const holders = await findCheckedInRoomHolders(manager, [roomId]);
  if (holders.size > 0) return;
  const stillDirty = await findRoomsAwaitingCleaning(manager, [roomId]);
  if (stillDirty.size > 0) return;
  await manager.update(Room, { id: room.id }, { status: RoomStatus.AVAILABLE });
}
