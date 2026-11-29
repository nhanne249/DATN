import { EntityManager } from 'typeorm';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import {
  computeRoomCharge,
  unassignedNightly,
} from '../booking/booking-helpers';
import { toVnDateKey } from '../common/utils/date.util';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Bookings in these statuses never occupy a room. */
export const NON_OCCUPYING_STATUSES = [
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];

export const isOccupying = (booking: Pick<Booking, 'status'>) =>
  !NON_OCCUPYING_STATUSES.includes(booking.status);

/** Money/quantity from an entity, raw query or JSON column → finite number. */
export const toAmount = (value: unknown): number => {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
};

const keyToTime = (key: string) => Date.parse(`${key}T00:00:00.000Z`);
const timeToKey = (time: number) => new Date(time).toISOString().slice(0, 10);

export const shiftDayKey = (key: string, days: number) =>
  timeToKey(keyToTime(key) + days * DAY_MS);

/** 'yyyy-MM-dd' → 'dd/MM' */
export const dayLabel = (key: string) =>
  `${key.slice(8, 10)}/${key.slice(5, 7)}`;

/** Vietnam calendar days ('yyyy-MM-dd') from the day of `start` to the day of `end`, inclusive. */
export function vnDayKeys(start: Date, end: Date): string[] {
  const keys: string[] = [];
  const last = keyToTime(toVnDateKey(end));
  for (let t = keyToTime(toVnDateKey(start)); t <= last; t += DAY_MS) {
    keys.push(timeToKey(t));
  }
  return keys;
}

/**
 * Nights a stay occupies, keyed by the Vietnam date the night starts on. The check-out
 * day is not a night; a same-day stay counts as one night (matches countNights()).
 */
export function stayNightKeys(checkIn: Date, checkOut: Date): string[] {
  const from = toVnDateKey(checkIn);
  const to = toVnDateKey(checkOut);
  if (to <= from) return [from];
  const keys: string[] = [];
  const end = keyToTime(to);
  for (let t = keyToTime(from); t < end; t += DAY_MS) keys.push(timeToKey(t));
  return keys;
}

/**
 * Physical rooms the booking occupies (occupancy can't exceed the hotel). Rooms sold but not placed
 * yet still count in the room revenue, not in the room-nights.
 */
const roomCount = (booking: Booking) => Math.max(1, booking.rooms?.length ?? 0);

export interface StayStats {
  /** Occupied rooms per night. */
  roomNightsByDay: Map<string, number>;
  /**
   * Room revenue earned per night — the room charge only, never services, minibar, laundry or
   * rentals (ADR / RevPAR are room metrics).
   */
  roomRevenueByDay: Map<string, number>;
}

/**
 * Room charge of one night: Σ nightly prices of the booking's rooms, including rooms sold but not
 * placed yet. A booking without rooms spreads its agreed room amount (`roomlessCharges`, see
 * roomlessRoomCharges) over its nights.
 */
function nightlyRoomRevenue(
  booking: Booking,
  nights: number,
  roomlessCharges?: Map<string, number>,
): number {
  if (booking.rooms?.length) {
    return booking.rooms.reduce(
      (sum, room) => sum + toAmount(room.priceAtBooking),
      unassignedNightly(booking),
    );
  }
  return (roomlessCharges?.get(booking.id) ?? 0) / nights;
}

/**
 * Occupied room-nights and earned room revenue for each of the given Vietnam days.
 * `roomlessCharges`: room charge of bookings that have no room assigned yet (bookingId → amount).
 */
export function buildStayStats(
  bookings: Booking[],
  days: string[],
  roomlessCharges?: Map<string, number>,
): StayStats {
  const roomNightsByDay = new Map(
    days.map((day): [string, number] => [day, 0]),
  );
  const roomRevenueByDay = new Map(
    days.map((day): [string, number] => [day, 0]),
  );

  for (const booking of bookings) {
    if (!isOccupying(booking)) continue;
    const nights = stayNightKeys(booking.checkIn, booking.checkOut);
    const rooms = roomCount(booking);
    const nightly = nightlyRoomRevenue(booking, nights.length, roomlessCharges);
    for (const night of nights) {
      const occupied = roomNightsByDay.get(night);
      if (occupied === undefined) continue;
      roomNightsByDay.set(night, occupied + rooms);
      roomRevenueByDay.set(night, (roomRevenueByDay.get(night) ?? 0) + nightly);
    }
  }

  return { roomNightsByDay, roomRevenueByDay };
}

/**
 * Agreed room charge (stored total minus services and extras) of the occupying bookings that
 * have no room yet — usually none or a handful (e.g. overbooked OTA reservations).
 */
export async function roomlessRoomCharges(
  manager: EntityManager,
  bookings: Booking[],
): Promise<Map<string, number>> {
  const roomless = bookings.filter(
    (booking) => isOccupying(booking) && !booking.rooms?.length,
  );
  const charges = new Map<string, number>();
  for (const booking of roomless) {
    charges.set(booking.id, await computeRoomCharge(manager, booking));
  }
  return charges;
}

export const sumValues = (values: Map<string, number>) =>
  Array.from(values.values()).reduce((sum, value) => sum + value, 0);

/** Sum of `amount` per Vietnam day of `date`. */
export function sumByVnDay<T>(
  rows: T[],
  date: (row: T) => Date,
  amount: (row: T) => unknown = () => 1,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const key = toVnDateKey(date(row));
    totals.set(key, (totals.get(key) ?? 0) + toAmount(amount(row)));
  }
  return totals;
}

/** part / whole as a percentage, capped at 100. */
export const percent = (part: number, whole: number) =>
  whole > 0 ? Math.min(100, (part / whole) * 100) : 0;
