import { Booking, BookingStatus } from '../booking/entities/booking.entity';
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
export const dayLabel = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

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

const roomCount = (booking: Booking) => Math.max(1, booking.rooms?.length ?? 0);

export interface StayStats {
  /** Occupied rooms per night. */
  roomNightsByDay: Map<string, number>;
  /** Booking value earned per night (booking total spread evenly over its nights). */
  revenueByDay: Map<string, number>;
}

/** Occupied room-nights and earned booking value for each of the given Vietnam days. */
export function buildStayStats(bookings: Booking[], days: string[]): StayStats {
  const roomNightsByDay = new Map(days.map((day): [string, number] => [day, 0]));
  const revenueByDay = new Map(days.map((day): [string, number] => [day, 0]));

  for (const booking of bookings) {
    if (!isOccupying(booking)) continue;
    const nights = stayNightKeys(booking.checkIn, booking.checkOut);
    const rooms = roomCount(booking);
    const nightlyRevenue = toAmount(booking.totalAmount) / nights.length;
    for (const night of nights) {
      const occupied = roomNightsByDay.get(night);
      if (occupied === undefined) continue;
      roomNightsByDay.set(night, occupied + rooms);
      revenueByDay.set(night, (revenueByDay.get(night) ?? 0) + nightlyRevenue);
    }
  }

  return { roomNightsByDay, revenueByDay };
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
