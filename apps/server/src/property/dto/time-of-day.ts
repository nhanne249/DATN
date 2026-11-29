import type { TransformFnParams } from 'class-transformer';

/**
 * Property check-in / check-out times are stored as 'HH:mm' — the only format the booking logic
 * reads (booking-helpers vnDateAtTime silently falls back to 14:00 / 12:00 for anything else).
 */
export const TIME_HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Accepts 'HH:mm:ss' (older clients / stored values) by dropping the seconds; else as-is. */
export const toHourMinute = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string'
    ? value.trim().replace(/^(\d{2}:\d{2}):\d{2}$/, '$1')
    : value;
