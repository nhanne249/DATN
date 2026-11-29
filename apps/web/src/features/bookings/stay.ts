/** Stay helpers shared by the booking screens. They mirror the server (common/utils/date.util.ts). */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh is UTC+7 all year
const DAY_MS = 24 * 60 * 60 * 1000;

const vnDayNumber = (value: string | Date): number =>
    Math.floor((new Date(value).getTime() + VN_OFFSET_MS) / DAY_MS);

/**
 * Hotel nights between check-in and check-out, counted in Vietnam calendar days (min 1) —
 * the same rule the server bills with, whatever the browser's timezone.
 */
export const countNights = (checkIn: string | Date, checkOut: string | Date): number =>
    Math.max(1, vnDayNumber(checkOut) - vnDayNumber(checkIn));

/**
 * PATCH body for the "Check-out" button.
 *
 * Only an early departure (between the planned check-in and check-out) sends the real departure
 * time, so the server re-prices the stay by the nights actually spent. A late click (the guest
 * left on time but staff checked them out afterwards) keeps the planned checkOut, so a forgotten
 * checkout never silently bills extra nights.
 */
export function buildCheckoutRequest(
    booking: { checkIn: string | Date; checkOut: string | Date },
    now: Date = new Date(),
): { data: { status: 'CHECKED_OUT'; checkOut?: string }; successMessage: string } {
    const plannedIn = new Date(booking.checkIn).getTime();
    const plannedOut = new Date(booking.checkOut).getTime();
    const early = now.getTime() > plannedIn && now.getTime() < plannedOut;
    if (!early) return { data: { status: 'CHECKED_OUT' }, successMessage: 'Khách đã trả phòng!' };
    // A departure on the planned day (e.g. 10:00 instead of 12:00) keeps the same nights
    const fewerNights = countNights(booking.checkIn, now) < countNights(booking.checkIn, booking.checkOut);
    return {
        data: { status: 'CHECKED_OUT', checkOut: now.toISOString() },
        successMessage: fewerNights
            ? 'Khách đã trả phòng sớm, hệ thống đã tính lại tiền phòng theo số đêm thực tế'
            : 'Khách đã trả phòng!',
    };
}
