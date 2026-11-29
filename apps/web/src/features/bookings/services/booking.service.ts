import axiosInstance from '@/lib/axios';
import { sumBy, toNumber } from '@/lib/format';

/** A room sold (e.g. by an OTA) that has no physical room yet; its price already counts in the bill. */
export interface UnassignedRoom {
  roomTypeId?: string;
  label: string;
  nightly: number;
}

export interface Booking {
  id: string;
  code: string;
  bookingCode: string;
  checkIn: string;
  checkOut: string;
  status: 'PENDING' | 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED' | 'NO_SHOW';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID' | 'REFUNDED';
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  adults: number;
  children: number;
  guestId: string;
  guest?: {
    id: string;
    name: string;
    email: string;
    phone: string;
    idNumber: string;
  };
  bookingRooms?: BookingRoom[];
  /** Rooms sold but not placed yet; their price already counts in the bill */
  unassignedRooms?: UnassignedRoom[];
  serviceUsages?: BookingServiceUsage[];
  payments?: BookingPayment[];
  source?: string;
  notes?: string | null;
  cancellationReason?: string | null;
  createdAt: string;
  nights?: number;
  /**
   * Bill breakdown — only in GET /bookings/:id. The server keeps
   * totalAmount = roomCharge + serviceCharges + extraCharges (minibar / laundry / rental
   * linked to the booking), so never add those charges on top of totalAmount.
   */
  roomCharge?: number;
  serviceCharges?: number;
  extraCharges?: number;
  extraChargeBreakdown?: BookingExtraCharges;
}

/** Minibar consumption, laundry orders and vehicle rentals billed on the booking. */
export interface BookingExtraCharges {
  minibar: number;
  laundry: number;
  rental: number;
}

export const EXTRA_CHARGE_LINES: { key: keyof BookingExtraCharges; label: string }[] = [
  { key: 'minibar', label: 'Minibar' },
  { key: 'laundry', label: 'Giặt ủi' },
  { key: 'rental', label: 'Thuê xe' },
];

export interface BookingBill {
  totalAmount: number;
  roomCharge: number;
  serviceCharges: number;
  extraCharges: number;
  /** Non-zero extra charges, in EXTRA_CHARGE_LINES order */
  extraLines: { key: keyof BookingExtraCharges; label: string; amount: number }[];
}

/**
 * Bill lines of a booking that always add up to the server totalAmount: room + services +
 * extras. Prefers the server breakdown (booking detail); without it (list rows) the room line is
 * whatever the service usages don't cover.
 */
export const getBookingBill = (
  booking?: Pick<Booking, 'totalAmount' | 'serviceUsages' | 'roomCharge' | 'serviceCharges' | 'extraChargeBreakdown'> | null,
): BookingBill => {
  const totalAmount = toNumber(booking?.totalAmount);
  const serviceCharges = booking?.serviceCharges !== undefined
    ? toNumber(booking.serviceCharges)
    : sumBy(booking?.serviceUsages, (usage) => usage.amount);
  const extraLines = EXTRA_CHARGE_LINES
    .map((line) => ({ ...line, amount: toNumber(booking?.extraChargeBreakdown?.[line.key]) }))
    .filter((line) => line.amount > 0);
  const extraCharges = sumBy(extraLines, (line) => line.amount);
  const roomCharge = booking?.roomCharge !== undefined
    ? toNumber(booking.roomCharge)
    : Math.max(0, totalAmount - serviceCharges - extraCharges);
  return { totalAmount, roomCharge, serviceCharges, extraCharges, extraLines };
};

/** Money fields are typed `number | string` because decimals may still arrive as strings — wrap them in toNumber(). */
export interface BookingRoom {
  id?: string;
  roomId?: string | null;
  priceAtBooking?: number | string;
  price?: number | string;
  room?: { id: string; roomNumber: string; floor?: string | number | null } | null;
  roomType?: { id: string; name: string } | null;
}

export interface BookingServiceUsage {
  id: string;
  quantity: number;
  unitPrice: number | string;
  amount: number | string;
  note?: string | null;
  notes?: string | null;
  createdAt: string;
  serviceId?: string;
  service?: { id: string; name: string; price?: number | string } | null;
}

export interface BookingPayment {
  id: string;
  amount: number | string;
  method?: string;
  paymentMethod?: string;
  notes?: string | null;
  note?: string | null;
  createdAt: string;
  paidAt?: string;
}

/** Mirrors the server PaymentMethod enum (apps/server/src/booking/entities/payment.entity.ts). */
export type PaymentMethod = 'CASH' | 'TRANSFER' | 'CREDIT_CARD' | 'MOMO' | 'VN_PAY' | 'OTHER';

export const PAYMENT_METHOD_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: 'CASH', label: 'Tiền mặt' },
  { value: 'TRANSFER', label: 'Chuyển khoản' },
  { value: 'CREDIT_CARD', label: 'Thẻ ngân hàng' },
  { value: 'MOMO', label: 'MoMo' },
  { value: 'VN_PAY', label: 'VNPay' },
  { value: 'OTHER', label: 'Khác' },
];

/**
 * Fields accepted by PATCH /bookings/:id. Totals / payment fields are NOT accepted —
 * the server recomputes them (record money through POST /bookings/:id/payments).
 */
export interface UpdateBookingDto {
  checkIn?: string;
  checkOut?: string;
  status?: Booking['status'];
  roomId?: string;
  bookingRoomId?: string;
  /** With roomId: add the room instead of replacing one (fills an unassigned room first) */
  addRoom?: boolean;
  adults?: number;
  children?: number;
  infants?: number;
  notes?: string;
  source?: string;
  guestId?: string;
}

export interface CreatePaymentDto {
  amount: number;
  paymentMethod: PaymentMethod;
  reference?: string;
  notes?: string;
}

/**
 * A catalog service is referenced by id (names are not unique); a free-text name creates a new
 * catalog service on the server.
 */
export type CreateServiceUsageDto = {
  quantity: number;
  priceAtBooking: number;
  notes?: string;
} & ({ serviceId: string; serviceName?: never } | { serviceName: string; serviceId?: never });

export const bookingService = {
  /** startDate/endDate are 'yyyy-MM-dd'; returns every booking overlapping the range. */
  getBookings: (propertyId: string, params?: { startDate?: string; endDate?: string }) =>
    axiosInstance.get<Booking[]>('/bookings', { params: { propertyId, ...params } }),
  
  getBooking: (id: string) =>
    axiosInstance.get<Booking>(`/bookings/${id}`),

  createBooking: (data: any) => 
    axiosInstance.post<Booking>('/bookings', data),

  updateBooking: (id: string, data: UpdateBookingDto) =>
    axiosInstance.patch<Booking>(`/bookings/${id}`, data),

  deleteBooking: (id: string) =>
    axiosInstance.delete(`/bookings/${id}`),

  // New Synced Endpoints
  addPayment: (bookingId: string, data: CreatePaymentDto) =>
    axiosInstance.post(`/bookings/${bookingId}/payments`, data),

  addServiceUsage: (bookingId: string, data: CreateServiceUsageDto) =>
    axiosInstance.post(`/bookings/${bookingId}/service-usages`, data),

  cancelBooking: (id: string, reason: string) =>
    axiosInstance.post(`/bookings/${id}/cancel`, { reason }),

  getServiceUsages: (bookingId: string) =>
    axiosInstance.get<any[]>(`/bookings/service-usages/${bookingId}`),

  updateServiceUsage: (id: string, data: { quantity?: number; unitPrice?: number; note?: string }) =>
    axiosInstance.patch(`/bookings/service-usages/${id}`, data),

  deleteServiceUsage: (id: string) =>
    axiosInstance.delete(`/bookings/service-usages/${id}`),

  createGuest: (data: any) =>
    axiosInstance.post('/guests', data),

  createTask: (data: any) =>
    axiosInstance.post('/tasks', data),
};
