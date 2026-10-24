/**
 * Coerce a money/number-like value coming from the API into a finite number.
 * Postgres decimal columns may arrive as strings (e.g. "500000.00"), so every
 * value that is used in arithmetic should go through this helper.
 */
export const toNumber = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

/** Sum a numeric field across a list, coercing every value with toNumber. */
export const sumBy = <T>(items: readonly T[] | null | undefined, pick: (item: T) => unknown): number =>
  (items || []).reduce((total, item) => total + toNumber(pick(item)), 0);

/** Format a money value with Vietnamese grouping, without currency suffix (e.g. "1.500.000"). */
export const formatMoney = (value: unknown): string =>
  Math.round(toNumber(value)).toLocaleString('vi-VN');

/** Format a money value with the "₫" suffix (e.g. "1.500.000 ₫"). */
export const formatVND = (value: unknown): string => `${formatMoney(value)} ₫`;
