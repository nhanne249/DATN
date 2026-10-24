/**
 * Date helpers for hotel business days.
 *
 * The process runs in UTC (see database/pg-setup.ts) while the hotel operates in
 * Asia/Ho_Chi_Minh, which is UTC+7 all year (no DST) — so a fixed offset is exact.
 */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** 'yyyy-MM-dd' of the given instant in Vietnam local time. */
export function toVnDateKey(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Today's Vietnam calendar date as 'yyyy-MM-dd'. */
export function vnToday(): string {
  return toVnDateKey(new Date());
}

/** Start (00:00 Vietnam time) of the day containing `value`, or of a 'yyyy-MM-dd' key. */
export function startOfVnDay(value: Date | string): Date {
  const key =
    typeof value === 'string' && DATE_ONLY.test(value) ? value : toVnDateKey(value);
  return new Date(Date.parse(`${key}T00:00:00.000Z`) - VN_OFFSET_MS);
}

/** Last millisecond (23:59:59.999 Vietnam time) of the day containing `value`. */
export function endOfVnDay(value: Date | string): Date {
  return new Date(startOfVnDay(value).getTime() + DAY_MS - 1);
}

function parseInstant(value: string): Date | undefined {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Lower bound of a date range taken from a query string. A date-only value is a Vietnam
 * calendar day; a full ISO timestamp is used as-is. Missing/invalid input → undefined.
 */
export function parseRangeStart(value?: string | null): Date | undefined {
  if (!value) return undefined;
  return DATE_ONLY.test(value) ? startOfVnDay(value) : parseInstant(value);
}

/**
 * Inclusive upper bound of a date range taken from a query string. A date-only value
 * covers the whole Vietnam calendar day. Missing/invalid input → undefined.
 */
export function parseRangeEnd(value?: string | null): Date | undefined {
  if (!value) return undefined;
  return DATE_ONLY.test(value) ? endOfVnDay(value) : parseInstant(value);
}

/** Hotel nights between check-in and check-out, counted in Vietnam calendar days (min 1). */
export function countNights(checkIn: Date | string, checkOut: Date | string): number {
  const from = Date.parse(`${toVnDateKey(checkIn)}T00:00:00.000Z`);
  const to = Date.parse(`${toVnDateKey(checkOut)}T00:00:00.000Z`);
  return Math.max(1, Math.round((to - from) / DAY_MS));
}
