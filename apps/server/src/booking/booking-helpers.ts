import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { EntityManager, QueryFailedError } from 'typeorm';
import { countNights, toVnDateKey } from '../common/utils/date.util';
import { Booking, BookingStatus } from './entities/booking.entity';
import { BookingRoom } from './entities/booking-room.entity';
import { Payment, PaymentStatus } from './entities/payment.entity';
import { ServiceUsage } from './entities/service-usage.entity';
import {
  MinibarTransaction,
  MinibarTransactionType,
} from '../minibar/entities/minibar-transaction.entity';
import {
  LaundryOrder,
  LaundryStatus,
} from '../laundry/entities/laundry-order.entity';
import {
  RentalStatus,
  VehicleRental,
} from '../rental/entities/vehicle-rental.entity';

/** Name of the unique index on bookings.bookingCode (see booking.entity.ts). */
export const BOOKING_CODE_INDEX = 'UQ_bookings_booking_code';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const round2 = (value: number): number => Math.round(value * 100) / 100;

// ===== Booking codes =====

const CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars → no modulo bias, no O/0/I/1

export function generateBookingCode(prefix = 'BK'): string {
  const suffix = Array.from(
    randomBytes(8),
    (b) => CODE_CHARSET[b % CODE_CHARSET.length],
  ).join('');
  return `${prefix}-${suffix}`;
}

export function isUniqueViolation(
  error: unknown,
  constraint?: string,
): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (
    error as QueryFailedError & {
      driverError?: { code?: string; constraint?: string };
    }
  ).driverError;
  return (
    driverError?.code === '23505' &&
    (!constraint || driverError.constraint === constraint)
  );
}

/**
 * Runs `insert` (a whole transaction) with a booking code. Generated codes are retried on the
 * rare unique-index collision; a caller-supplied code that already exists is a 409.
 */
export async function withBookingCode<T>(
  insert: (bookingCode: string) => Promise<T>,
  requestedCode?: string,
): Promise<T> {
  const fixedCode = requestedCode?.trim();
  for (let attempt = 1; ; attempt++) {
    try {
      return await insert(fixedCode || generateBookingCode());
    } catch (error) {
      if (!isUniqueViolation(error, BOOKING_CODE_INDEX)) throw error;
      if (fixedCode)
        throw new ConflictException(
          `Booking code "${fixedCode}" is already in use`,
        );
      if (attempt >= 5) throw error;
    }
  }
}

// ===== Dates =====

export function parseInstant(value: string | Date, field: string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime()))
    throw new BadRequestException(`${field} is not a valid date`);
  return date;
}

export function assertStayRange(checkIn: Date, checkOut: Date): void {
  if (checkOut.getTime() <= checkIn.getTime()) {
    throw new BadRequestException('checkOut must be after checkIn');
  }
}

/** 'yyyy-MM-dd' (validated) or any ISO timestamp → Vietnam calendar date key. Invalid → undefined. */
export function toDateKey(value: string): string | undefined {
  if (DATE_KEY.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
      ? value
      : undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : toVnDateKey(date);
}

export function addDaysToKey(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00.000Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function diffDateKeys(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) /
      DAY_MS,
  );
}

/** Instant of `HH:mm` Vietnam time on the given calendar date (falls back when time is malformed). */
export function vnDateAtTime(
  dateKey: string,
  time: string | undefined | null,
  fallback: string,
): Date {
  const hhmm = time && TIME_HH_MM.test(time) ? time : fallback;
  return new Date(`${dateKey}T${hhmm}:00.000+07:00`);
}

/** Calendar-date stay → instants at the property's check-in / check-out times (default 14:00 / 12:00). */
export function stayFromDateKeys(
  checkInKey: string,
  checkOutKey: string,
  property?: {
    checkInTime?: string | null;
    checkOutTime?: string | null;
  } | null,
): { checkIn: Date; checkOut: Date } {
  return {
    checkIn: vnDateAtTime(checkInKey, property?.checkInTime, '14:00'),
    checkOut: vnDateAtTime(checkOutKey, property?.checkOutTime, '12:00'),
  };
}

// ===== Status rules =====

export const BOOKING_STATUS_TRANSITIONS: Record<
  BookingStatus,
  BookingStatus[]
> = {
  [BookingStatus.PENDING]: [
    BookingStatus.CONFIRMED,
    BookingStatus.CHECKED_IN,
    BookingStatus.CANCELLED,
    BookingStatus.NO_SHOW,
  ],
  [BookingStatus.CONFIRMED]: [
    BookingStatus.CHECKED_IN,
    BookingStatus.CANCELLED,
    BookingStatus.NO_SHOW,
    BookingStatus.PENDING,
  ],
  [BookingStatus.CHECKED_IN]: [
    BookingStatus.CHECKED_OUT,
    BookingStatus.CONFIRMED,
  ],
  [BookingStatus.CHECKED_OUT]: [],
  [BookingStatus.CANCELLED]: [],
  [BookingStatus.NO_SHOW]: [],
};

export const TERMINAL_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.CHECKED_OUT,
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];

export const CANCELLABLE_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

export function assertStatusTransition(
  from: BookingStatus,
  to: BookingStatus,
): void {
  if (from === to) return;
  const allowed = BOOKING_STATUS_TRANSITIONS[from] ?? [];
  if (allowed.includes(to)) return;
  throw new BadRequestException(
    allowed.length
      ? `Cannot change booking status from ${from} to ${to}. Allowed: ${allowed.join(', ')}.`
      : `Booking is ${from}; its status can no longer be changed.`,
  );
}

/** Shared by POST /bookings/:id/cancel, PATCH status=CANCELLED and OTA cancellations. */
export function applyBookingCancellation(
  booking: Booking,
  reason?: string | null,
): void {
  if (!CANCELLABLE_BOOKING_STATUSES.includes(booking.status)) {
    throw new BadRequestException(
      `Cannot cancel a booking with status "${booking.status}". Only PENDING or CONFIRMED bookings can be cancelled.`,
    );
  }
  booking.status = BookingStatus.CANCELLED;
  booking.cancellationReason = reason?.trim() || '';
}

// ===== Totals =====

export async function sumServiceUsages(
  manager: EntityManager,
  bookingId: string,
): Promise<number> {
  const row = await manager
    .createQueryBuilder(ServiceUsage, 'su')
    .select('COALESCE(SUM(su.amount), 0)', 'total')
    .where('su.bookingId = :bookingId', { bookingId })
    .getRawOne<{ total: number | string }>();
  return Number(row?.total ?? 0);
}

export async function sumCompletedPayments(
  manager: EntityManager,
  bookingId: string,
): Promise<number> {
  const row = await manager
    .createQueryBuilder(Payment, 'p')
    .select('COALESCE(SUM(p.amount), 0)', 'total')
    .where('p.bookingId = :bookingId', { bookingId })
    .andWhere('p.status = :status', { status: PaymentStatus.COMPLETED })
    .getRawOne<{ total: number | string }>();
  return Number(row?.total ?? 0);
}

// ===== Extra charges (minibar / laundry / vehicle rental) =====

export interface ExtraCharges {
  minibar: number;
  laundry: number;
  rental: number;
  total: number;
}

/** Bookings that take no new charges — nothing will be collected on them. */
export const CHARGE_CLOSED_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
];

/**
 * Charges billed on top of rooms and service usages, per type:
 * - minibar: CONSUME transactions (RESTOCK is stock keeping, never billed) of the booking's rooms;
 * - laundry: orders of the booking's rooms that are not CANCELLED;
 * - rental: rentals linked to the booking that are not CANCELLED and not already billed as a
 *   service usage (serviceUsageId).
 * Charges without a booking link (walk-in laundry, rentals of non-staying guests) are not included.
 */
export async function getExtraCharges(
  manager: EntityManager,
  bookingId: string,
): Promise<ExtraCharges> {
  const minibar = await manager
    .createQueryBuilder(MinibarTransaction, 'mt')
    .innerJoin(BookingRoom, 'br', 'br.id = mt.bookingRoomId')
    .select('COALESCE(SUM(mt.totalPrice), 0)', 'total')
    .where('br.bookingId = :bookingId', { bookingId })
    .andWhere('mt.type = :consume', {
      consume: MinibarTransactionType.CONSUME,
    })
    .getRawOne<{ total: number | string }>();
  // laundry_orders.bookingRoomId has no FK, so it is a varchar column: compare as text.
  const laundry = await manager
    .createQueryBuilder(LaundryOrder, 'lo')
    .innerJoin(BookingRoom, 'br', 'CAST(br.id AS varchar) = lo.bookingRoomId')
    .select('COALESCE(SUM(lo.totalAmount), 0)', 'total')
    .where('br.bookingId = :bookingId', { bookingId })
    .andWhere('lo.status <> :cancelled', {
      cancelled: LaundryStatus.CANCELLED,
    })
    .getRawOne<{ total: number | string }>();
  const rental = await manager
    .createQueryBuilder(VehicleRental, 'vr')
    .select('COALESCE(SUM(vr.totalAmount), 0)', 'total')
    .where('vr.bookingId = :bookingId', { bookingId })
    .andWhere('vr.status <> :cancelled', {
      cancelled: RentalStatus.CANCELLED,
    })
    .andWhere('vr.serviceUsageId IS NULL')
    .getRawOne<{ total: number | string }>();

  const charges = {
    minibar: round2(Number(minibar?.total ?? 0)),
    laundry: round2(Number(laundry?.total ?? 0)),
    rental: round2(Number(rental?.total ?? 0)),
  };
  return {
    ...charges,
    total: round2(charges.minibar + charges.laundry + charges.rental),
  };
}

/** Σ minibar + laundry + rental charges of the booking (see getExtraCharges). */
export async function sumExtraCharges(
  manager: EntityManager,
  bookingId: string,
): Promise<number> {
  return (await getExtraCharges(manager, bookingId)).total;
}

/** New minibar / laundry / rental charges can't go on a CANCELLED or NO_SHOW booking (CHECKED_OUT is fine). */
export function assertBookingAcceptsCharges(
  booking: Pick<Booking, 'status'>,
): void {
  if (CHARGE_CLOSED_BOOKING_STATUSES.includes(booking.status)) {
    throw new BadRequestException(
      `Cannot add charges to a ${booking.status} booking`,
    );
  }
}

// ===== Recalculation =====

/**
 * Room charge = countNights × Σ nightly room prices. A booking without rooms (e.g. an OTA
 * booking still waiting for a room) keeps the room amount it was agreed at, i.e. the stored
 * total minus services and extras — so call this BEFORE changing services / extras.
 */
/** Σ nightly price of the rooms sold but not placed yet. */
export function unassignedNightly(
  booking: Partial<Pick<Booking, 'unassignedRooms'>>,
): number {
  return (booking.unassignedRooms ?? []).reduce(
    (sum, room) => sum + Number(room.nightly || 0),
    0,
  );
}

/**
 * Room charge of the stay: nights × (Σ assigned rooms' nightly price + Σ unassigned rooms' nightly
 * price). A legacy room-less booking without unassigned entries keeps its agreed amount
 * (totalAmount net of services and extras).
 */
export async function computeRoomCharge(
  manager: EntityManager,
  booking: Pick<Booking, 'id' | 'checkIn' | 'checkOut' | 'totalAmount'> &
    Partial<Pick<Booking, 'unassignedRooms'>>,
): Promise<number> {
  const rooms = await manager.find(BookingRoom, {
    where: { bookingId: booking.id },
    select: ['id', 'priceAtBooking'],
  });
  const pending = unassignedNightly(booking);
  if (rooms.length > 0 || pending > 0) {
    const nightly = rooms.reduce(
      (sum, room) => sum + Number(room.priceAtBooking || 0),
      pending,
    );
    return round2(countNights(booking.checkIn, booking.checkOut) * nightly);
  }
  const services = await sumServiceUsages(manager, booking.id);
  const extras = await sumExtraCharges(manager, booking.id);
  return Math.max(
    0,
    round2(Number(booking.totalAmount || 0) - services - extras),
  );
}

export interface BookingTotals {
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
}

/**
 * totalAmount = roomCharge + Σ service usages + Σ extra charges (minibar / laundry / rental);
 * remainingAmount = max(0, total − Σ completed payments).
 */
export async function applyBookingTotals(
  manager: EntityManager,
  bookingId: string,
  roomCharge: number,
): Promise<BookingTotals> {
  const services = await sumServiceUsages(manager, bookingId);
  const extras = await sumExtraCharges(manager, bookingId);
  const paidAmount = await sumCompletedPayments(manager, bookingId);
  const totalAmount = round2(roomCharge + services + extras);
  const remainingAmount = Math.max(0, round2(totalAmount - paidAmount));
  await manager.update(
    Booking,
    { id: bookingId },
    { totalAmount, paidAmount, remainingAmount },
  );
  return { totalAmount, paidAmount, remainingAmount };
}

function lockBookingRow(
  manager: EntityManager,
  bookingId: string,
  propertyId?: string,
): Promise<Booking | null> {
  const qb = manager
    .createQueryBuilder(Booking, 'booking')
    .setLock('pessimistic_write')
    .where('booking.id = :bookingId', { bookingId });
  if (propertyId)
    qb.andWhere('booking.propertyId = :propertyId', { propertyId });
  return qb.getOne();
}

/**
 * Re-derives a booking's totals inside the caller's transaction (for modules whose charges count
 * toward the bill): row-locks the booking, captures its room charge, runs `change` — the write
 * that edits / cancels / removes a charge, if any — and stores the new totals. Capturing the room
 * charge before the change keeps a room-less booking's agreed room amount intact.
 * A booking that no longer exists is skipped (returns null); `change` still runs.
 */
export async function recalculateBookingTotals(
  manager: EntityManager,
  bookingId: string,
  change?: () => Promise<unknown>,
): Promise<BookingTotals | null> {
  const booking = await lockBookingRow(manager, bookingId);
  if (!booking) {
    await change?.();
    return null;
  }
  const roomCharge = await computeRoomCharge(manager, booking);
  await change?.();
  return applyBookingTotals(manager, booking.id, roomCharge);
}

/**
 * Links a NEW charge to a booking inside the caller's transaction: locks the booking (scoped to
 * the property when given), rejects CANCELLED / NO_SHOW bookings with 400, runs `write` and
 * re-derives the totals. CHECKED_OUT bookings accept it (e.g. a minibar find after checkout).
 */
export async function addBookingCharge<T>(
  manager: EntityManager,
  target: { bookingId: string; propertyId?: string },
  write: () => Promise<T>,
): Promise<T> {
  const booking = await lockBookingRow(
    manager,
    target.bookingId,
    target.propertyId,
  );
  if (!booking) throw new NotFoundException('Booking not found');
  assertBookingAcceptsCharges(booking);
  const roomCharge = await computeRoomCharge(manager, booking);
  const result = await write();
  await applyBookingTotals(manager, booking.id, roomCharge);
  return result;
}

/** Re-derives paid / remaining from the payments without touching totalAmount. */
export async function refreshBookingBalance(
  manager: EntityManager,
  booking: Pick<Booking, 'id' | 'totalAmount'>,
): Promise<void> {
  const paidAmount = await sumCompletedPayments(manager, booking.id);
  const remainingAmount = Math.max(
    0,
    round2(Number(booking.totalAmount || 0) - paidAmount),
  );
  await manager.update(
    Booking,
    { id: booking.id },
    { paidAmount, remainingAmount },
  );
}
