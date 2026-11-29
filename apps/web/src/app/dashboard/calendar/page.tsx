'use client';
import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Filter, Layers, Plus } from 'lucide-react';
import { format, addDays, subDays, startOfDay, isSameDay } from 'date-fns';
import { vi } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';
import { BookingModal } from '@/features/bookings/components/BookingModal';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { useAuthStore } from '@/store/use-auth-store';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useBookings, useBooking, useBookingMutation, invalidateBookingQueries } from '@/features/bookings/hooks/use-bookings';
import { buildCheckoutRequest, countNights } from '@/features/bookings/stay';
import { useRoomTypes } from '@/features/rooms/hooks/use-rooms';
import { useServices } from '@/features/bookings/hooks/use-services';
import { useProperty } from '@/features/settings/hooks/use-settings';
import {
    bookingService,
    Booking,
    BookingServiceUsage,
    getBookingBill,
    PaymentMethod,
    PAYMENT_METHOD_OPTIONS,
    UpdateBookingDto,
} from '@/features/bookings/services/booking.service';
import { settingsService } from '@/features/settings/services/settings.service';
import { toNumber, sumBy, formatMoney } from '@/lib/format';
import { escapeHtml, printHtmlInSandbox } from '@/lib/html';
import { getErrorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type BookingStatus = Booking['status'];

interface EditBookingData {
    checkIn: string;
    checkOut: string;
    status: BookingStatus;
    roomId: string;
}

const DATETIME_LOCAL = "yyyy-MM-dd'T'HH:mm";

const PAYMENT_STATUS_LABEL: Record<string, string> = {
    UNPAID: 'Chưa thanh toán',
    PENDING: 'Chưa thanh toán',
    PARTIAL: 'Một phần',
    PAID: 'Đã thanh toán',
    REFUNDED: 'Hoàn tiền',
};

/** The first real room of the booking (the calendar adds virtual `unassigned_*` slots). */
const getAssignedRoomId = (booking?: Booking | null): string =>
    booking?.bookingRooms?.find((br) => br.roomId && !br.roomId.startsWith('unassigned_'))?.roomId || '';

/** Edit-form values for a booking. */
const editFormFrom = (booking: Booking): EditBookingData => ({
    checkIn: format(new Date(booking.checkIn), DATETIME_LOCAL),
    checkOut: format(new Date(booking.checkOut), DATETIME_LOCAL),
    status: booking.status,
    roomId: getAssignedRoomId(booking),
});

const getRoomLabel = (booking?: Booking | null): string => {
    const rooms = booking?.bookingRooms || [];
    const numbers = rooms.map((br) => br.room?.roomNumber).filter(Boolean);
    if (numbers.length) return numbers.join(', ');
    const types = rooms.map((br) => br.roomType?.name).filter(Boolean);
    if (types.length) return `${types.join(', ')} (chưa xếp phòng)`;
    return 'Chưa xếp phòng';
};

const getNights = (booking: Pick<Booking, 'checkIn' | 'checkOut'>): number =>
    countNights(booking.checkIn, booking.checkOut);

export default function CalendarPage() {
    const { activePropertyId: propertyId } = useAuthStore();
    const queryClient = useQueryClient();
    const [startDate, setStartDate] = useState(startOfDay(new Date()));
    const daysToShow = 14;
    const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);

    // Visible window as calendar days; the server treats 'yyyy-MM-dd' as the whole Vietnam day
    // and returns every booking overlapping the range (no limit).
    const range = useMemo(() => ({
        startDate: format(startDate, 'yyyy-MM-dd'),
        endDate: format(addDays(startDate, daysToShow - 1), 'yyyy-MM-dd'),
    }), [startDate]);

    // Hooks
    const { data: roomTypesRaw = [], isLoading: loadingTypes } = useRoomTypes(propertyId || '');
    const { data: bookingsRaw = [], isLoading: loadingBookings } = useBookings(propertyId || '', range);
    const { data: availableServices = [] } = useServices(propertyId || '');
    const { data: property } = useProperty(propertyId || '');
    const { updateBooking, addPayment, cancelBooking, createTask, isUpdating, isAddingPayment } = useBookingMutation();

    // Local computed state for legacy compatibility
    const roomTypes = useMemo(() => {
        const virtualRooms: any[] = [];
        const bookings = Array.isArray(bookingsRaw) ? bookingsRaw : [];

        bookings.forEach((b) => {
            // Room-less bookings, and bookings with rooms sold but not placed yet (OTA overbooking)
            const pending = b.unassignedRooms?.length ?? 0;
            if (!b.bookingRooms?.length || pending > 0) {
                const vRoomId = `unassigned_${b.id}`;
                const partial = !!b.bookingRooms?.length;
                virtualRooms.push({
                    id: vRoomId,
                    roomNumber: partial
                        ? `Đơn ${b.code || b.bookingCode} (+${pending} chưa xếp)`
                        : `Đơn ${b.code || b.bookingCode}`,
                    floor: '-',
                    isVirtual: true
                });
            }
        });

        if (virtualRooms.length === 0) {
            virtualRooms.push({ id: null, roomNumber: 'Trống', floor: '-' });
        }

        return [{
            id: 'unassigned',
            name: 'Đơn chờ xếp phòng',
            rooms: virtualRooms
        }, ...roomTypesRaw];
    }, [roomTypesRaw, bookingsRaw]);

    const bookings = useMemo(() => {
        const arrBookings = Array.isArray(bookingsRaw) ? bookingsRaw : [];
        return arrBookings.map((b) => {
            const hasNoRoom = !b.bookingRooms?.length;
            if (hasNoRoom) {
                return { ...b, bookingRooms: [{ roomId: `unassigned_${b.id}` }] };
            }
            // Remap any booking-room without an assigned roomId to the virtual slot
            const newBookingRooms = (b.bookingRooms || []).map((br) =>
                br.roomId ? br : { ...br, roomId: `unassigned_${b.id}` }
            );
            // Also show the stay on the "waiting for a room" row while rooms are still unplaced
            if (b.unassignedRooms?.length) newBookingRooms.push({ roomId: `unassigned_${b.id}` } as any);
            return { ...b, bookingRooms: newBookingRooms };
        });
    }, [bookingsRaw]);

    const loading = loadingTypes || loadingBookings;

    // Drag-to-book State
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState<{ roomId: string, roomTypeId: string, roomName: string, date: Date } | null>(null);
    const [dragCurrent, setDragCurrent] = useState<Date | null>(null);

    // Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [modalData, setModalData] = useState<any>(null);
    const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
    const [editBookingData, setEditBookingData] = useState<EditBookingData>({ checkIn: '', checkOut: '', status: 'PENDING', roomId: '' });
    const [isEditingBooking, setIsEditingBooking] = useState(false);

    // Full booking details (service usages with service names, payments, paid/remaining).
    // Keyed by booking id, so a slow response for booking A can never show up under booking B.
    const { data: bookingDetail } = useBooking(selectedBookingId || '');
    const bookingSummary = useMemo(
        () => (selectedBookingId ? bookingsRaw.find((b) => b.id === selectedBookingId) : undefined),
        [bookingsRaw, selectedBookingId],
    );
    const selectedBooking: Booking | undefined =
        bookingDetail && bookingDetail.id === selectedBookingId ? bookingDetail : bookingSummary;
    const detailReady = !!bookingDetail && bookingDetail.id === selectedBookingId;
    const bookingServices: BookingServiceUsage[] = detailReady ? bookingDetail.serviceUsages || [] : [];

    // Payment dialog State
    const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');

    // Services State
    const [newService, setNewService] = useState({ serviceId: '', quantity: 1, unitPrice: 0, customName: '' });
    const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
    const [serviceToRemove, setServiceToRemove] = useState<{ id: string } | null>(null);
    const [serviceBusy, setServiceBusy] = useState(false);
    const [showCancelDialog, setShowCancelDialog] = useState(false);
    const [cancelReason, setCancelReason] = useState('');

    // Money figures (always coerced — decimals may arrive as strings). The server totalAmount
    // already includes services and minibar / laundry / rental charges: never add them on top.
    const bill = getBookingBill(selectedBooking);
    const totalAmount = bill.totalAmount;
    const servicesTotal = bill.serviceCharges;
    const roomTotal = bill.roomCharge;
    const paidAmount = selectedBooking
        ? (selectedBooking.paidAmount !== undefined && selectedBooking.paidAmount !== null
            ? toNumber(selectedBooking.paidAmount)
            : sumBy(selectedBooking.payments, (p) => p.amount))
        : 0;
    const remainingAmount = selectedBooking
        ? (selectedBooking.remainingAmount !== undefined && selectedBooking.remainingAmount !== null
            ? toNumber(selectedBooking.remainingAmount)
            : Math.max(0, totalAmount - paidAmount))
        : 0;
    const canCollectPayment = !!selectedBooking
        && remainingAmount > 0
        && !['CANCELLED', 'NO_SHOW'].includes(selectedBooking.status);

    // Compute date range
    const dates = useMemo(() => {
        return Array.from({ length: daysToShow }).map((_, i) => addDays(startDate, i));
    }, [startDate, daysToShow]);

    // Global drag cancel
    useEffect(() => {
        const handleGlobalMouseUp = () => {
            if (isDragging) {
                setIsDragging(false);
                setDragStart(null);
                setDragCurrent(null);
            }
        };
        window.addEventListener('mouseup', handleGlobalMouseUp);
        return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
    }, [isDragging]);

    // Drag Handlers
    const handleCellMouseDown = (room: any, type: any, date: Date, e: React.MouseEvent) => {
        // The "unassigned bookings" rows are not real rooms: nothing can be booked on them
        if (room.id === null || room.isVirtual) return;
        e.preventDefault(); // prevent text selection
        setIsDragging(true);
        setDragStart({ roomId: room.id, roomTypeId: type.id, roomName: `${type.name} - ${room.roomNumber}`, date });
        setDragCurrent(date);
    };

    const handleCellMouseEnter = (room: any, date: Date) => {
        if (room.id === null) return;
        if (isDragging && dragStart?.roomId === room.id) {
            setDragCurrent(date);
        }
    };

    const handleCellMouseUp = (room: any, type: any, date: Date) => {
        if (room.id === null || room.isVirtual) {
            setIsDragging(false);
            setDragStart(null);
            setDragCurrent(null);
            return;
        }
        if (isDragging && dragStart) {
            if (dragStart.roomId === room.id) {
                const sDate = dragStart.date <= date ? dragStart.date : date;
                const eDate = dragStart.date <= date ? date : dragStart.date;

                setModalData({
                    roomId: room.id,
                    roomTypeId: type.id,
                    roomName: `${type.name} - ${room.roomNumber}`,
                    checkIn: sDate,
                    checkOut: addDays(eDate, 1) // default checkout next day
                });
                setIsModalOpen(true);
            }
            setIsDragging(false);
            setDragStart(null);
            setDragCurrent(null);
        }
    };

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'PENDING': return 'bg-blue-500/20 border-blue-500/30 text-blue-600';
            case 'CONFIRMED': return 'bg-purple-500/20 border-purple-500/30 text-purple-600';
            case 'CHECKED_IN': return 'bg-emerald-500/20 border-emerald-500/30 text-emerald-600';
            case 'CHECKED_OUT': return 'bg-zinc-500/20 border-zinc-500/30 text-gray-500';
            case 'CANCELLED': return 'bg-red-500/20 border-red-500/30 text-red-400';
            case 'NO_SHOW': return 'bg-orange-500/20 border-orange-500/30 text-orange-500';
            default: return 'bg-blue-500/20 border-blue-500/30 text-blue-600';
        }
    };

    const handlePrevious = () => setStartDate(subDays(startDate, 7));
    const handleNext = () => setStartDate(addDays(startDate, 7));
    const handleToday = () => setStartDate(startOfDay(new Date()));

    const handleSelectBooking = (bookingId: string) => {
        const booking = bookingsRaw.find((b) => b.id === bookingId);
        if (!booking) return;
        setIsEditingBooking(false);
        setQuantityDrafts({});
        setNewService({ serviceId: '', quantity: 1, unitPrice: 0, customName: '' });
        setEditBookingData(editFormFrom(booking));
        setSelectedBookingId(booking.id);
    };

    // Edit mode starts from the freshest copy (the detail once loaded) and "Hủy" throws the
    // draft away, so an abandoned change can never be saved later with another edit.
    const startEditingBooking = () => {
        if (!selectedBooking) return;
        setEditBookingData(editFormFrom(selectedBooking));
        setIsEditingBooking(true);
    };

    const cancelEditingBooking = () => {
        if (selectedBooking) setEditBookingData(editFormFrom(selectedBooking));
        setIsEditingBooking(false);
    };

    /** What the (read-only unless editing) form shows. */
    const bookingFormValues: EditBookingData =
        isEditingBooking || !selectedBooking ? editBookingData : editFormFrom(selectedBooking);

    const closeBookingDetails = () => {
        setSelectedBookingId(null);
        setIsEditingBooking(false);
        setQuantityDrafts({});
    };

    /** Save only the fields PATCH /bookings/:id accepts, and only those that changed. */
    const handleSaveBookingEdit = async () => {
        if (!selectedBooking) return;

        const data: UpdateBookingDto = {};
        if (editBookingData.status !== selectedBooking.status) {
            data.status = editBookingData.status;
        }

        const originalCheckIn = format(new Date(selectedBooking.checkIn), DATETIME_LOCAL);
        const originalCheckOut = format(new Date(selectedBooking.checkOut), DATETIME_LOCAL);
        if (!editBookingData.checkIn || !editBookingData.checkOut) {
            toast.error('Vui lòng nhập thời gian nhận và trả phòng');
            return;
        }
        if (new Date(editBookingData.checkOut) <= new Date(editBookingData.checkIn)) {
            toast.error('Thời gian trả phòng phải sau thời gian nhận phòng');
            return;
        }
        if (editBookingData.checkIn !== originalCheckIn) {
            data.checkIn = new Date(editBookingData.checkIn).toISOString();
        }
        if (editBookingData.checkOut !== originalCheckOut) {
            data.checkOut = new Date(editBookingData.checkOut).toISOString();
        }

        const originalRoomId = getAssignedRoomId(selectedBooking);
        if (editBookingData.roomId && editBookingData.roomId !== originalRoomId) {
            data.roomId = editBookingData.roomId;
            const bookingRoomId = selectedBooking.bookingRooms?.[0]?.id;
            if (bookingRoomId) data.bookingRoomId = bookingRoomId;
        }

        if (Object.keys(data).length === 0) {
            toast.info('Không có thay đổi nào để lưu');
            setIsEditingBooking(false);
            return;
        }

        try {
            await updateBooking({ id: selectedBooking.id, data });
            setIsEditingBooking(false);
        } catch {
            // the mutation shows the server's error message
        }
    };

    const handleCheckIn = async () => {
        if (!selectedBooking) return;
        try {
            await updateBooking({ id: selectedBooking.id, data: { status: 'CHECKED_IN' }, successMessage: 'Khách đã nhận phòng' });
            setEditBookingData((prev) => ({ ...prev, status: 'CHECKED_IN' }));
        } catch {
            // the mutation shows the server's error message
        }
    };

    const handleCheckout = async () => {
        if (!selectedBooking) return;
        try {
            await updateBooking({ id: selectedBooking.id, ...buildCheckoutRequest(selectedBooking) });
            closeBookingDetails();
        } catch {
            // the mutation shows the server's error message
        }
    };

    const handleConfirmPayment = async () => {
        if (!selectedBooking || remainingAmount <= 0) return;
        try {
            await addPayment({
                bookingId: selectedBooking.id,
                data: {
                    // server accepts at most 2 decimals
                    amount: Math.round(remainingAmount * 100) / 100,
                    paymentMethod,
                    notes: `Thu tiền còn lại đơn ${selectedBooking.code || selectedBooking.bookingCode}`,
                },
            });
            setPaymentDialogOpen(false);
        } catch {
            // the mutation shows the server's error message
        }
    };

    const handleCancelBooking = () => {
        if (!selectedBooking) return;
        setCancelReason('');
        setShowCancelDialog(true);
    };

    const confirmCancelBooking = async () => {
        if (!selectedBooking) return;
        try {
            await cancelBooking({ id: selectedBooking.id, reason: cancelReason || 'Không có lý do' });
            setShowCancelDialog(false);
            closeBookingDetails();
        } catch {
            // the mutation shows the server's error message
        }
    };

    const getDefaultTemplate = (type: string): string => {
        if (type === 'invoice') {
            return [
                '<div style="font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; color: #333;">',
                '<div style="text-align: center; margin-bottom: 30px;">',
                '<h1 style="color: #1a56db; margin: 0;">HÓA ĐƠN THANH TOÁN</h1>',
                '<p>Ngày in: {{printDate}}</p></div>',
                '<div style="display:flex;justify-content:space-between;margin-bottom:30px;border-bottom:1px solid #eee;padding-bottom:20px;">',
                '<div><h3>Thông tin Khách sạn</h3><p><strong>Tên:</strong> {{propertyName}}</p><p><strong>Hotline:</strong> {{propertyPhone}}</p><p><strong>Địa chỉ:</strong> {{propertyAddress}}</p></div>',
                '<div style="text-align:right"><h3>Thông tin Khách hàng</h3><p><strong>Tên khách:</strong> {{guestName}}</p><p><strong>SĐT:</strong> {{guestPhone}}</p><p><strong>Mã ĐP:</strong> {{bookingCode}}</p></div>',
                '</div>',
                '<table style="width:100%;border-collapse:collapse;margin-bottom:30px">',
                '<thead><tr style="background:#f8fafc">',
                '<th style="padding:12px;border:1px solid #e2e8f0">Hạng mục</th>',
                '<th style="padding:12px;border:1px solid #e2e8f0;text-align:center">SL</th>',
                '<th style="padding:12px;border:1px solid #e2e8f0;text-align:right">Đơn giá</th>',
                '<th style="padding:12px;border:1px solid #e2e8f0;text-align:right">Thành tiền</th>',
                '</tr></thead><tbody>',
                '<tr><td style="padding:12px;border:1px solid #e2e8f0">Tiền phòng ({{roomName}})</td>',
                '<td style="padding:12px;border:1px solid #e2e8f0;text-align:center">{{nights}} đêm</td>',
                '<td style="padding:12px;border:1px solid #e2e8f0;text-align:right">{{roomPrice}} đ</td>',
                '<td style="padding:12px;border:1px solid #e2e8f0;text-align:right">{{roomTotal}} đ</td></tr>',
                '{{servicesList}}</tbody>',
                '<tfoot><tr style="background:#f8fafc;font-weight:bold">',
                '<td colspan="3" style="padding:12px;border:1px solid #e2e8f0;text-align:right">TỔNG CỘNG:</td>',
                '<td style="padding:12px;border:1px solid #e2e8f0;text-align:right;color:#ea580c">{{grandTotal}} đ</td></tr>',
                '<tr><td colspan="3" style="padding:12px;border:1px solid #e2e8f0;text-align:right">Đã thanh toán:</td>',
                '<td style="padding:12px;border:1px solid #e2e8f0;text-align:right">{{paidAmount}} đ</td></tr>',
                '<tr style="background:#f8fafc;font-weight:bold"><td colspan="3" style="padding:12px;border:1px solid #e2e8f0;text-align:right">CÒN LẠI:</td>',
                '<td style="padding:12px;border:1px solid #e2e8f0;text-align:right;color:#b91c1c">{{balanceDue}} đ</td></tr>',
                '</tfoot></table>',
                '<div style="display:flex;justify-content:space-between;margin-top:50px">',
                '<div style="text-align:center;width:50%"><p><strong>Khách hàng</strong></p><p style="font-style:italic;color:#666;font-size:12px">(Ký &amp; ghi rõ họ tên)</p></div>',
                '<div style="text-align:center;width:50%"><p><strong>Lễ tân</strong></p><p style="font-style:italic;color:#666;font-size:12px">(Ký &amp; ghi rõ họ tên)</p></div>',
                '</div>',
                '<div style="text-align:center;margin-top:80px;font-size:12px;color:#888"><p>Cảm ơn quý khách đã sử dụng dịch vụ của chúng tôi!</p></div>',
                '</div>'
            ].join('\n');
        }
        return [
            '<div style="font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; color: #333;">',
            '<div style="text-align: center; margin-bottom: 30px;">',
            '<h1 style="color: #10b981; margin: 0;">PHIẾU XÁC NHẬN ĐẶT CỌC</h1>',
            '<p>Ngày in: {{printDate}}</p></div>',
            '<div style="border:2px dashed #10b981;padding:20px;border-radius:8px;margin-bottom:30px;background:#f0fdf4">',
            '<h2 style="text-align:center;margin-top:0;color:#047857">SỐ TIỀN CỌC: {{paidAmount}} VND</h2>',
            '</div>',
            '<div style="display:flex;justify-content:space-between;margin-bottom:30px">',
            '<div style="width:48%"><h3>Thông tin Khách sạn</h3><p><strong>Tên:</strong> {{propertyName}}</p><p><strong>Hotline:</strong> {{propertyPhone}}</p></div>',
            '<div style="width:48%"><h3>Thông tin Khách hàng</h3><p><strong>Tên khách:</strong> {{guestName}}</p><p><strong>SĐT:</strong> {{guestPhone}}</p></div>',
            '</div>',
            '<h3>Chi tiết Đặt phòng (Mã: {{bookingCode}})</h3>',
            '<table style="width:100%;border-collapse:collapse;margin-bottom:30px"><tbody>',
            '<tr><td style="padding:10px;border-bottom:1px solid #eee"><strong>Phòng:</strong></td><td style="padding:10px;border-bottom:1px solid #eee">{{roomName}}</td></tr>',
            '<tr><td style="padding:10px;border-bottom:1px solid #eee"><strong>Nhận phòng:</strong></td><td style="padding:10px;border-bottom:1px solid #eee">{{checkInDate}} ({{checkInTime}})</td></tr>',
            '<tr><td style="padding:10px;border-bottom:1px solid #eee"><strong>Trả phòng:</strong></td><td style="padding:10px;border-bottom:1px solid #eee">{{checkOutDate}} ({{checkOutTime}})</td></tr>',
            '<tr><td style="padding:10px;border-bottom:1px solid #eee"><strong>Tổng tiền:</strong></td><td style="padding:10px;border-bottom:1px solid #eee;font-weight:bold">{{grandTotal}} VND</td></tr>',
            '<tr><td style="padding:10px;border-bottom:1px solid #eee;color:#b91c1c"><strong>Còn phải thu:</strong></td><td style="padding:10px;border-bottom:1px solid #eee;font-weight:bold;color:#b91c1c">{{balanceDue}} VND</td></tr>',
            '</tbody></table>',
            '<div style="display:flex;justify-content:space-between;margin-top:50px">',
            '<div style="text-align:center;width:50%"><p><strong>Khách hàng</strong></p><p style="font-style:italic;color:#666;font-size:12px">(Ký &amp; ghi rõ họ tên)</p></div>',
            '<div style="text-align:center;width:50%"><p><strong>Đại diện Khách sạn</strong></p><p style="font-style:italic;color:#666;font-size:12px">(Ký &amp; ghi rõ họ tên)</p></div>',
            '</div></div>'
        ].join('\n');
    };

    const handlePrint = async (type: string) => {
        if (!selectedBooking || !detailReady) {
            toast.error('Đang tải chi tiết đặt phòng, vui lòng thử lại');
            return;
        }
        const booking = selectedBooking;

        let content = getDefaultTemplate(type);
        try {
            const res = await settingsService.getPrintTemplate(type, propertyId || '');
            if (res.status === 200 && res.data && typeof res.data.content === 'string' && res.data.content.trim()) {
                content = res.data.content;
            }
        } catch {
            // No custom template for this property — fall back to the default one.
        }

        try {
            const checkIn = new Date(booking.checkIn);
            const checkOut = new Date(booking.checkOut);
            const nights = countNights(checkIn, checkOut);

            let servicesHtml = '';
            for (const s of bookingServices) {
                servicesHtml += `
            <tr>
                <td style="padding: 12px; border: 1px solid #e2e8f0;">${escapeHtml(s.service?.name || 'Dịch vụ')}</td>
                <td style="padding: 12px; border: 1px solid #e2e8f0; text-align: center;">${escapeHtml(toNumber(s.quantity))}</td>
                <td style="padding: 12px; border: 1px solid #e2e8f0; text-align: right;">${escapeHtml(formatMoney(s.unitPrice))} đ</td>
                <td style="padding: 12px; border: 1px solid #e2e8f0; text-align: right;">${escapeHtml(formatMoney(s.amount))} đ</td>
            </tr>`;
            }
            // Minibar / laundry / rental charges are part of grandTotal (server totalAmount).
            for (const line of bill.extraLines) {
                servicesHtml += `
            <tr>
                <td style="padding: 12px; border: 1px solid #e2e8f0;">${escapeHtml(line.label)}</td>
                <td style="padding: 12px; border: 1px solid #e2e8f0; text-align: center;">—</td>
                <td style="padding: 12px; border: 1px solid #e2e8f0; text-align: right;">—</td>
                <td style="padding: 12px; border: 1px solid #e2e8f0; text-align: right;">${escapeHtml(formatMoney(line.amount))} đ</td>
            </tr>`;
            }

            // Every value is escaped: guest data comes from the public booking form.
            const values: Record<string, string> = {
                printDate: escapeHtml(format(new Date(), 'dd/MM/yyyy HH:mm')),
                propertyName: escapeHtml(property?.name || ''),
                propertyPhone: escapeHtml(property?.phone || ''),
                propertyAddress: escapeHtml(property?.address || ''),
                guestName: escapeHtml(booking.guest?.name || 'Khách vãng lai'),
                guestPhone: escapeHtml(booking.guest?.phone || '...'),
                bookingCode: escapeHtml(booking.code || booking.bookingCode || ''),
                roomName: escapeHtml(getRoomLabel(booking)),
                checkInDate: escapeHtml(format(checkIn, 'dd/MM/yyyy')),
                checkInTime: escapeHtml(format(checkIn, 'HH:mm')),
                checkOutDate: escapeHtml(format(checkOut, 'dd/MM/yyyy')),
                checkOutTime: escapeHtml(format(checkOut, 'HH:mm')),
                nights: escapeHtml(nights),
                roomPrice: escapeHtml(formatMoney(roomTotal / nights)),
                roomTotal: escapeHtml(formatMoney(roomTotal)),
                servicesList: servicesHtml,
                grandTotal: escapeHtml(formatMoney(totalAmount)),
                paidAmount: escapeHtml(formatMoney(paidAmount)),
                paidAmountText: escapeHtml(paidAmount > 0 ? `${formatMoney(paidAmount)} đồng` : 'Không có'),
                balanceDue: escapeHtml(formatMoney(remainingAmount)),
            };

            // Function replacer: avoids `$&`-style patterns in values being interpreted.
            content = content.replace(/{{\s*(\w+)\s*}}/g, (match, key: string) =>
                Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match,
            );

            printHtmlInSandbox(content);
        } catch (error) {
            console.error(error);
            toast.error("Lỗi khi tạo bản in");
        }
    };

    const refreshSelectedBooking = () => {
        invalidateBookingQueries(queryClient, selectedBookingId || undefined);
    };

    const handleAddServiceUsage = async () => {
        if (!selectedBooking) return;
        if (!newService.serviceId) {
            toast.error("Vui lòng chọn một dịch vụ");
            return;
        }

        const isCustom = newService.serviceId === 'NEW_SERVICE';
        const serviceName = isCustom
            ? newService.customName.trim()
            : availableServices.find((s: any) => s.id === newService.serviceId)?.name;
        if (!serviceName) {
            toast.error(isCustom ? 'Vui lòng nhập tên dịch vụ' : 'Dịch vụ không tồn tại');
            return;
        }
        const quantity = Math.floor(toNumber(newService.quantity));
        const unitPrice = toNumber(newService.unitPrice);
        if (quantity < 1) {
            toast.error('Số lượng phải lớn hơn 0');
            return;
        }
        if (unitPrice < 0) {
            toast.error('Đơn giá không hợp lệ');
            return;
        }

        setServiceBusy(true);
        try {
            // The server adds the usage AND adjusts the booking totals — no booking PATCH needed.
            await bookingService.addServiceUsage(
                selectedBooking.id,
                isCustom
                    ? { serviceName, quantity, priceAtBooking: unitPrice }
                    : { serviceId: newService.serviceId, quantity, priceAtBooking: unitPrice },
            );
            setNewService({ serviceId: '', quantity: 1, unitPrice: 0, customName: '' });
            if (isCustom) {
                // a custom name creates a new catalog service on the server
                queryClient.invalidateQueries({ queryKey: ['services', propertyId || ''] });
            }
            refreshSelectedBooking();
            toast.success('Đã thêm dịch vụ');
        } catch (error) {
            toast.error(getErrorMessage(error, 'Không thể thêm dịch vụ'));
        } finally {
            setServiceBusy(false);
        }
    };

    const handleRemoveServiceUsage = async (usageId: string) => {
        setServiceBusy(true);
        try {
            await bookingService.deleteServiceUsage(usageId);
            refreshSelectedBooking();
            toast.success('Đã xóa dịch vụ');
        } catch (error) {
            toast.error(getErrorMessage(error, 'Không thể xóa dịch vụ'));
        } finally {
            setServiceBusy(false);
        }
    };

    /** Commit a quantity edit (on blur / Enter) instead of on every keystroke. */
    const commitServiceQuantity = async (usage: BookingServiceUsage) => {
        const draft = quantityDrafts[usage.id];
        if (draft === undefined) return;
        const clearDraft = () => setQuantityDrafts((prev) => {
            const next = { ...prev };
            delete next[usage.id];
            return next;
        });

        const newQuantity = Math.floor(Number(draft));
        if (!Number.isFinite(newQuantity) || newQuantity < 1) {
            toast.error('Số lượng phải lớn hơn 0');
            clearDraft();
            return;
        }
        if (newQuantity === toNumber(usage.quantity)) {
            clearDraft();
            return;
        }

        setServiceBusy(true);
        try {
            // The server recomputes the usage amount and the booking totals.
            await bookingService.updateServiceUsage(usage.id, { quantity: newQuantity });
            refreshSelectedBooking();
        } catch (error) {
            toast.error(getErrorMessage(error, 'Không thể cập nhật số lượng'));
        } finally {
            clearDraft();
            setServiceBusy(false);
        }
    };

    const handleRequestCleaning = async () => {
        if (!selectedBooking || !selectedBooking.bookingRooms?.length) return;
        const roomId = getAssignedRoomId(selectedBooking);
        if (!roomId) {
            toast.error('Đơn chưa được xếp phòng');
            return;
        }
        try {
            const payload = {
                title: 'Dọn sơ',
                type: 'HOUSEKEEPING',
                status: 'PENDING',
                roomId: roomId,
                bookingId: selectedBooking.id,
                propertyId: propertyId,
                description: `Yêu cầu dọn sơ phòng ${getRoomLabel(selectedBooking)} đang có khách lưu trú.`
            };
            await createTask(payload);
            closeBookingDetails();
        } catch {
            // the mutation shows the server's error message
        }
    };

    return (
        <div className="flex flex-col h-[calc(100vh-80px)] gap-4">
            <div className="flex justify-between items-center">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-gray-900 mb-1">Lịch phòng</h1>
                    <p className="text-sm text-gray-500">Timeline kéo thả và quản lý phòng trực quan.</p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" className="border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100" onClick={handleToday}>
                        Hôm nay
                    </Button>
                    <div className="flex items-center bg-gray-50 border border-gray-200 rounded-md">
                        <Button variant="ghost" size="icon" onClick={handlePrevious} className="h-9 w-9 text-gray-500 hover:text-blue-700 rounded-none border-r border-gray-200">
                            <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <Popover open={isDatePickerOpen} onOpenChange={setIsDatePickerOpen}>
                            <PopoverTrigger asChild>
                                <Button variant="ghost" className="px-4 text-sm font-medium text-gray-900 flex items-center gap-2 w-[240px] justify-center hover:bg-gray-100 rounded-none h-9">
                                    <CalendarIcon className="h-4 w-4 text-gray-400" />
                                    {format(startDate, 'dd/MM/yyyy')} - {format(addDays(startDate, daysToShow - 1), 'dd/MM/yyyy')}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0 bg-white border-gray-200 text-gray-800" align="center">
                                <Calendar
                                    mode="single"
                                    selected={startDate}
                                    onSelect={(date) => {
                                        if (date) {
                                            setStartDate(startOfDay(date));
                                            setIsDatePickerOpen(false);
                                        }
                                    }}
                                    initialFocus
                                    className="bg-white text-gray-800"
                                />
                            </PopoverContent>
                        </Popover>
                        <Button variant="ghost" size="icon" onClick={handleNext} className="h-9 w-9 text-gray-500 hover:text-blue-700 rounded-none border-l border-gray-200">
                            <ChevronRight className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            </div>

            <Card className="flex-1 bg-white border-gray-200 overflow-hidden flex flex-col items-stretch">
                <CardContent className="p-0 flex-1 flex flex-col relative h-full">
                    {loading && (
                        <div className="absolute inset-0 z-50 bg-white/50 backdrop-blur-sm flex items-center justify-center">
                            <span className="text-gray-500">Đang tải dữ liệu lịch...</span>
                        </div>
                    )}

                    {/* Outer Scroll Container */}
                    <div className="flex-1 overflow-auto flex flex-col relative custom-scrollbar">
                        <div className="flex flex-col min-w-max relative flex-1">
                            {/* Header: Dates */}
                            <div className="flex border-b border-gray-200 w-full sticky top-0 z-40 bg-white">
                                {/* Corner cell */}
                                <div className="w-48 flex-shrink-0 border-r border-gray-200 p-3 bg-gray-50 flex items-center justify-between sticky left-0 z-50">
                                    <span className="text-sm font-medium text-gray-500">Phòng</span>
                                    <Filter className="h-4 w-4 text-gray-400" />
                                </div>
                                {/* Dates row */}
                                <div className="flex-1 flex">
                                    {dates.map((date, i) => (
                                        <div key={i} className={`flex-1 min-w-[80px] flex flex-col items-center justify-center p-2 border-r border-gray-200 ${isSameDay(date, new Date()) ? 'bg-blue-500/10' : ''}`}>
                                            <span className="text-xs font-medium text-gray-400 uppercase">{format(date, 'eee', { locale: vi })}</span>
                                            <span className={`text-lg font-bold ${isSameDay(date, new Date()) ? 'text-blue-400' : 'text-gray-700'}`}>
                                                {format(date, 'dd')}
                                            </span>
                                            <span className="text-xs text-gray-400 truncate max-w-full">{format(date, 'MM/yyyy')}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Timeline Grid Body */}
                            <div className="flex-1 flex relative">
                                {/* Y-Axis: Rooms */}
                                <div className="w-48 flex-shrink-0 border-r border-gray-200 bg-white sticky left-0 z-30">
                                    {roomTypes.map(type => (
                                        <div key={type.id}>
                                            <div className="p-2 h-[38px] bg-gray-100/50 border-b border-gray-200 flex items-center gap-2">
                                                <Layers className="h-4 w-4 text-gray-400 flex-shrink-0" />
                                                <span className="text-xs font-medium text-gray-600 truncate" title={type.name}>{type.name}</span>
                                            </div>
                                            {type.rooms?.map((room: any) => {
                                                const statusLabel: Record<string, string> = {
                                                    CLEANING: 'Dọn phòng',
                                                    MAINTENANCE: 'Bảo trì',
                                                    BLOCKED: 'Tạm khóa',
                                                    OCCUPIED: 'Có khách',
                                                };
                                                const statusBadge: Record<string, string> = {
                                                    CLEANING: 'bg-yellow-100 text-yellow-700',
                                                    MAINTENANCE: 'bg-red-100 text-red-700',
                                                    BLOCKED: 'bg-gray-200 text-gray-500',
                                                    OCCUPIED: 'bg-blue-100 text-blue-700',
                                                };
                                                return (
                                                    <div key={room.id} className="h-16 border-b border-gray-200 p-3 flex flex-col justify-center relative group">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-sm font-medium text-gray-900">{room.roomNumber}</span>
                                                            {room.status && room.status !== 'AVAILABLE' && (
                                                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${statusBadge[room.status] ?? 'bg-gray-100 text-gray-500'}`}>
                                                                    {statusLabel[room.status] ?? room.status}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span className="text-xs text-gray-400">{room.floor ? `Tầng ${room.floor}` : ''}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>

                                {/* Grid & Bookings */}
                                <div className="flex-1 relative overflow-hidden flex flex-col">
                                    {/* Grid Lines Overlay */}
                                    <div className="absolute inset-0 flex pointer-events-none z-0">
                                        {dates.map((date, i) => (
                                            <div key={i} className={`flex-1 min-w-[80px] border-r border-gray-200/50 ${isSameDay(date, new Date()) ? 'bg-blue-500/5' : ''}`}></div>
                                        ))}
                                    </div>

                                    {/* Room Rows & Booking Render*/}
                                    {roomTypes.map(type => (
                                        <div key={type.id} className="relative z-10 flex flex-col">
                                            {/* Type Header Row Spacer */}
                                            <div className="h-[38px] border-b border-gray-200/50 bg-gray-50/10 w-full flex">
                                                {/* Grey out the row corresponding to the category header */}
                                            </div>

                                            {/* Actual Room Rows */}
                                            {type.rooms?.map((room: any) => {
                                                // Find bookings for this room
                                                const roomBookings = bookings.filter(b => b.bookingRooms?.some((br) => br.roomId === room.id));

                                                const isDateBooked = (date: Date) =>
                                                    roomBookings.some(b => {
                                                        const ci = new Date(b.checkIn);
                                                        const co = new Date(b.checkOut);
                                                        return ci <= date && date < co && !['CANCELLED', 'NO_SHOW'].includes(b.status);
                                                    });

                                                const cellBg = (date: Date) => {
                                                    if (isDateBooked(date)) return '';
                                                    if (room.status === 'CLEANING') return 'bg-yellow-50';
                                                    if (room.status === 'MAINTENANCE') return 'bg-red-50';
                                                    if (room.status === 'BLOCKED') return 'bg-gray-100';
                                                    return '';
                                                };

                                                // Calculate drag overlay bounds if active on this room
                                                let dragStyle = {};
                                                let showDrag = false;
                                                if (isDragging && dragStart && dragStart.roomId === room.id && dragCurrent) {
                                                    const sDate = dragStart.date <= dragCurrent ? dragStart.date : dragCurrent;
                                                    const eDate = dragStart.date <= dragCurrent ? dragCurrent : dragStart.date;

                                                    const msPerDay = 1000 * 60 * 60 * 24;
                                                    const startOffsetDays = (sDate.getTime() - startDate.getTime()) / msPerDay;
                                                    // Make drag visual range include +1 day for visual clarity when dragging entire cells
                                                    const durationDays = (eDate.getTime() - sDate.getTime()) / msPerDay + 1;

                                                    const drawStartDay = Math.max(0, startOffsetDays);
                                                    const drawEndDay = Math.min(daysToShow, startOffsetDays + durationDays);
                                                    const drawWidth = drawEndDay - drawStartDay;

                                                    const leftPercent = (drawStartDay / daysToShow) * 100;
                                                    const widthPercent = (drawWidth / daysToShow) * 100;

                                                    if (drawWidth > 0) {
                                                        showDrag = true;
                                                        dragStyle = {
                                                            left: `${leftPercent}%`,
                                                            width: `calc(${widthPercent}%)`
                                                        };
                                                    }
                                                }

                                                return (
                                                    <div key={room.id} className="h-16 border-b border-gray-200 flex w-full relative transition-colors select-none">
                                                        {/* Rendering bookings as absolute blocks */}
                                                        {roomBookings.map(booking => {
                                                            const checkIn = new Date(booking.checkIn);
                                                            const checkOut = new Date(booking.checkOut);

                                                            // Calculate if booking overlaps the current view
                                                            if (checkOut <= startDate || checkIn >= addDays(startDate, daysToShow)) return null;

                                                            const msPerDay = 1000 * 60 * 60 * 24;
                                                            // Fractional days since timeline start
                                                            const startOffsetDays = (checkIn.getTime() - startDate.getTime()) / msPerDay;
                                                            const durationDays = (checkOut.getTime() - checkIn.getTime()) / msPerDay;

                                                            // Clamp to view limits
                                                            const drawStartDay = Math.max(0, startOffsetDays);
                                                            const drawEndDay = Math.min(daysToShow, startOffsetDays + durationDays);
                                                            const drawWidth = Math.max(0, drawEndDay - drawStartDay);

                                                            const leftPercent = (drawStartDay / daysToShow) * 100;
                                                            const widthPercent = (drawWidth / daysToShow) * 100;

                                                            return (
                                                                <div
                                                                    key={booking.id}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleSelectBooking(booking.id);
                                                                    }}
                                                                    className={`absolute top-2 bottom-2 rounded-md border p-1.5 overflow-hidden flex flex-col cursor-pointer shadow-sm transition-all z-20 ${getStatusColor(booking.status)} hover:brightness-110`}
                                                                    style={{
                                                                        left: `${leftPercent}%`,
                                                                        width: `calc(${widthPercent}%)`, // Exact exact fractional width
                                                                    }}
                                                                >
                                                                    <div className="flex justify-between items-center whitespace-nowrap">
                                                                        <span className="text-xs font-bold truncate max-w-full">{booking.guest?.name || 'Walk-in'}</span>
                                                                        <span className="text-[10px] opacity-70 ml-1 flex-shrink-0">{booking.nights ?? getNights(booking)}N</span>
                                                                    </div>
                                                                    <span className="text-[10px] truncate opacity-80 mt-auto">{booking.code}</span>
                                                                </div>
                                                            );
                                                        })}

                                                        {/* Drag Selection Overlay */}
                                                        {showDrag && (
                                                            <div
                                                                className="absolute top-1 bottom-1 bg-blue-500/30 border-2 border-dashed border-blue-400/50 rounded pointer-events-none z-10 opacity-70"
                                                                style={dragStyle}
                                                            />
                                                        )}

                                                        {/* Empty Cells for interaction (Add Booking) */}
                                                        {dates.map((date, i) => (
                                                            <div
                                                                key={i}
                                                                className={`flex-1 min-w-[80px] h-full flex items-center justify-center cursor-crosshair transition-all z-10 border-r border-transparent hover:bg-gray-100/40 ${cellBg(date)}`}
                                                                onMouseDown={(e) => handleCellMouseDown(room, type, date, e)}
                                                                onMouseEnter={() => handleCellMouseEnter(room, date)}
                                                                onMouseUp={() => handleCellMouseUp(room, type, date)}
                                                            />
                                                        ))}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>

            <BookingModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                initialData={modalData}
            />

            {/* View/Edit Details Dialog */}
            {
                selectedBooking && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={closeBookingDetails}>
                        <Card className="w-full max-w-4xl bg-white border-gray-200 p-6 flex flex-col gap-4 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                            <div className="flex justify-between items-center border-b border-gray-200 pb-2">
                                <h2 className="text-lg font-bold text-gray-900">Quản lý Đặt phòng</h2>
                                <button onClick={closeBookingDetails} className="text-gray-500 hover:text-blue-700">&times;</button>
                            </div>

                            <Tabs defaultValue="info" className="w-full text-sm">
                                <TabsList className="grid w-full grid-cols-2 bg-gray-50 mb-4 h-9 p-1">
                                    <TabsTrigger value="info" className="text-xs data-[state=active]:bg-gray-100 data-[state=active]:text-gray-900 text-gray-500">Thông tin chung</TabsTrigger>
                                    <TabsTrigger value="services" className="text-xs data-[state=active]:bg-gray-100 data-[state=active]:text-gray-900 text-gray-500">Dịch vụ bổ sung</TabsTrigger>
                                </TabsList>
                                <TabsContent value="info" className="mt-0 focus-visible:outline-none">
                                    <fieldset disabled={!isEditingBooking} className="border-none p-0 m-0 min-w-0 w-full space-y-4">
                                        <div className="text-gray-600 space-y-2 mb-4 bg-gray-50 p-4 rounded-md border border-gray-200 relative overflow-hidden">
                                            {selectedBooking.source !== 'walk-in' && selectedBooking.status === 'PENDING' && (
                                                <div className="absolute top-0 right-0 bg-orange-500/20 text-orange-400 text-xs px-3 py-1 font-semibold rounded-bl-lg border-b border-l border-orange-500/30">
                                                    CẦN XÁC NHẬN
                                                </div>
                                            )}
                                            <p><strong className="text-gray-500 w-32 inline-block">Mã Booking:</strong> <span className="text-gray-900 font-bold">{selectedBooking.code}</span></p>
                                            <p><strong className="text-gray-500 w-32 inline-block">Khách hàng:</strong> <span className="text-blue-400 font-medium">{selectedBooking.guest?.name || 'Walk-in'} ({selectedBooking.guest?.phone || 'Chưa cập nhật'})</span></p>
                                            <p><strong className="text-gray-500 w-32 inline-block">Phòng:</strong> <span className="text-gray-900 font-medium">{getRoomLabel(selectedBooking)}</span></p>
                                            <p><strong className="text-gray-500 w-32 inline-block">Nguồn:</strong> <span className="uppercase text-gray-900 font-medium">{selectedBooking.source === 'walk-in' ? 'Khách lẻ / Trực tiếp' : selectedBooking.source}</span></p>
                                            <p><strong className="text-gray-500 w-32 inline-block">TG Tạo đơn:</strong> <span className="text-gray-600">{selectedBooking.createdAt ? format(new Date(selectedBooking.createdAt), "HH:mm - dd/MM/yyyy") : '—'}</span></p>
                                            {selectedBooking.status === 'CANCELLED' && selectedBooking.cancellationReason && (
                                                <p><strong className="text-red-400 w-32 inline-block">Lý do hủy:</strong> <span className="text-red-300 font-medium italic">{selectedBooking.cancellationReason}</span></p>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <label className="block text-xs text-gray-400 uppercase mb-1">Nhận phòng</label>
                                                <input
                                                    type="datetime-local"
                                                    className="w-full bg-gray-50 border border-gray-200 rounded p-2 text-gray-900 [color-scheme:light]"
                                                    value={bookingFormValues.checkIn}
                                                    onChange={e => setEditBookingData({ ...editBookingData, checkIn: e.target.value })}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs text-gray-400 uppercase mb-1">Trả phòng</label>
                                                <input
                                                    type="datetime-local"
                                                    className="w-full bg-gray-50 border border-gray-200 rounded p-2 text-gray-900 [color-scheme:light]"
                                                    value={bookingFormValues.checkOut}
                                                    onChange={e => setEditBookingData({ ...editBookingData, checkOut: e.target.value })}
                                                />
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <label className="block text-xs text-gray-400 uppercase mb-1">Phòng xếp (Gán phòng)</label>
                                                <select
                                                    className="w-full bg-gray-50 border border-gray-200 rounded p-2 text-gray-900"
                                                    value={bookingFormValues.roomId || ''}
                                                    onChange={e => setEditBookingData({ ...editBookingData, roomId: e.target.value })}
                                                >
                                                    <option value="">-- Chưa xếp phòng --</option>
                                                    {roomTypes.filter((t: any) => t.id !== 'unassigned').map((type: any) => (
                                                        <optgroup key={type.id} label={type.name}>
                                                            {type.rooms?.map((room: any) => (
                                                                <option key={room.id} value={room.id}>{room.roomNumber}</option>
                                                            ))}
                                                        </optgroup>
                                                    ))}
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block text-xs text-gray-400 uppercase mb-1">Trạng thái</label>
                                                <select
                                                    className="w-full bg-gray-50 border border-gray-200 rounded p-2 text-gray-900"
                                                    value={bookingFormValues.status}
                                                    onChange={e => setEditBookingData({ ...editBookingData, status: e.target.value as BookingStatus })}
                                                >
                                                    <option value="PENDING">Chờ xác nhận</option>
                                                    <option value="CONFIRMED">Đã xác nhận</option>
                                                    <option value="CHECKED_IN">Đang lưu trú</option>
                                                    <option value="CHECKED_OUT">Đã trả phòng</option>
                                                    <option value="CANCELLED">Đã hủy</option>
                                                    <option value="NO_SHOW">Không đến</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block text-xs text-gray-400 uppercase mb-1">Thanh toán</label>
                                                <div className="w-full bg-gray-50 border border-gray-200 rounded p-2 text-gray-900">
                                                    {PAYMENT_STATUS_LABEL[selectedBooking.paymentStatus] || selectedBooking.paymentStatus || '—'}
                                                </div>
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-xs text-gray-400 uppercase mb-1">Cơ cấu Doanh thu</label>
                                            <div className="bg-gray-50 border border-gray-200 rounded p-3 text-sm flex flex-col gap-2">
                                                <div className="flex justify-between items-center text-gray-500">
                                                    <span>Tiền phòng:</span>
                                                    <span className="text-gray-700">{formatMoney(roomTotal)} VND</span>
                                                </div>
                                                <div className="flex justify-between items-center text-gray-500">
                                                    <span>Tiền dịch vụ:</span>
                                                    <span className="text-gray-700">{formatMoney(servicesTotal)} VND</span>
                                                </div>
                                                {bill.extraLines.map((line) => (
                                                    <div key={line.key} className="flex justify-between items-center text-gray-500">
                                                        <span>{line.label}:</span>
                                                        <span className="text-gray-700">{formatMoney(line.amount)} VND</span>
                                                    </div>
                                                ))}
                                                <div className="flex justify-between items-center border-t border-gray-200 pt-2 mt-1">
                                                    <span className="text-gray-600 uppercase text-xs">Tổng thu khách (VND):</span>
                                                    <span className="font-bold text-orange-400">{formatMoney(totalAmount)}</span>
                                                </div>
                                                <div className="flex justify-between items-center text-gray-500">
                                                    <span>Đã thanh toán:</span>
                                                    <span className="text-emerald-600">{formatMoney(paidAmount)} VND</span>
                                                </div>
                                                <div className="flex justify-between items-center text-gray-500">
                                                    <span>Còn lại:</span>
                                                    <span className={remainingAmount > 0 ? 'text-red-500 font-semibold' : 'text-gray-500'}>{formatMoney(remainingAmount)} VND</span>
                                                </div>
                                                <p className="text-[11px] text-gray-400">Tổng tiền do hệ thống tự tính theo số đêm, dịch vụ và phụ phí (minibar, giặt ủi, thuê xe).</p>
                                            </div>
                                        </div>
                                    </fieldset>
                                </TabsContent>

                                <TabsContent value="services" className="mt-0 focus-visible:outline-none">
                                    <fieldset disabled={!isEditingBooking || serviceBusy} className="border-none p-0 m-0 min-w-0 w-full space-y-4">
                                        <div className="flex gap-2 flex-wrap mb-2">
                                            <select
                                                className="flex-1 bg-gray-50 border border-gray-200 rounded p-2 text-gray-900 text-sm min-w-40"
                                                value={newService.serviceId}
                                                onChange={e => {
                                                    const val = e.target.value;
                                                    if (val === 'NEW_SERVICE') {
                                                        setNewService(prev => ({ ...prev, serviceId: val, unitPrice: 0, customName: '' }));
                                                    } else {
                                                        const srv = availableServices.find((s: any) => s.id === val);
                                                        setNewService(prev => ({ ...prev, serviceId: val, unitPrice: srv ? toNumber(srv.price) : 0, customName: '' }));
                                                    }
                                                }}
                                            >
                                                <option value="">-- Chọn dịch vụ --</option>
                                                {availableServices.map((s: any) => (
                                                    <option key={s.id} value={s.id}>{s.name} ({formatMoney(s.price)} VND)</option>
                                                ))}
                                                <option value="NEW_SERVICE">+ Tạo dịch vụ tùy chỉnh</option>
                                            </select>

                                            {newService.serviceId === 'NEW_SERVICE' && (
                                                <input
                                                    type="text"
                                                    className="w-full sm:w-auto flex-1 bg-gray-50 border border-gray-200 rounded p-2 text-gray-900 text-sm"
                                                    value={newService.customName}
                                                    onChange={e => setNewService({ ...newService, customName: e.target.value })}
                                                    placeholder="Tên dịch vụ mới"
                                                />
                                            )}

                                            <input
                                                type="number"
                                                min="0"
                                                className="w-28 bg-gray-50 border border-gray-200 rounded p-2 text-right text-gray-900 text-sm"
                                                value={newService.unitPrice}
                                                onChange={e => setNewService({ ...newService, unitPrice: Number(e.target.value) })}
                                                placeholder="Đơn giá"
                                            />
                                            <input
                                                type="number"
                                                min="1"
                                                className="w-16 bg-gray-50 border border-gray-200 rounded p-2 text-center text-gray-900 text-sm"
                                                value={newService.quantity}
                                                onChange={e => setNewService({ ...newService, quantity: Number(e.target.value) })}
                                                placeholder="SL"
                                            />
                                            <Button onClick={handleAddServiceUsage} className="bg-blue-600 hover:bg-blue-700 text-white px-3 flex-shrink-0"><Plus className="w-4 h-4" /></Button>
                                        </div>
                                        <div className="border border-gray-200 rounded overflow-hidden">
                                            <table className="w-full text-sm text-left text-gray-600">
                                                <thead className="bg-gray-50 text-xs text-gray-500">
                                                    <tr>
                                                        <th className="px-3 py-2 font-medium">Dịch vụ</th>
                                                        <th className="px-3 py-2 font-medium text-center">SL</th>
                                                        <th className="px-3 py-2 font-medium text-right">Tổng (VND)</th>
                                                        <th className="px-3 py-2"></th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {!detailReady ? (
                                                        <tr>
                                                            <td colSpan={4} className="px-3 py-6 text-center text-gray-400 text-xs">Đang tải dịch vụ...</td>
                                                        </tr>
                                                    ) : bookingServices.length > 0 ? bookingServices.map(usage => (
                                                        <tr key={usage.id} className="border-b border-gray-200/50 bg-white/50 hover:bg-gray-50">
                                                            <td className="px-3 py-2 text-gray-900">{usage.service?.name || 'Dịch vụ'}
                                                                {toNumber(usage.unitPrice) !== toNumber(usage.service?.price) && <span className="text-xs text-gray-400 block">({formatMoney(usage.unitPrice)} đ/sp)</span>}
                                                            </td>
                                                            <td className="px-3 py-2 text-center">
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    className="w-16 bg-white border border-gray-200 rounded p-1 text-center text-gray-900 text-xs outline-none focus:border-zinc-500"
                                                                    value={quantityDrafts[usage.id] ?? String(usage.quantity)}
                                                                    onChange={e => {
                                                                        const value = e.target.value;
                                                                        setQuantityDrafts(prev => ({ ...prev, [usage.id]: value }));
                                                                    }}
                                                                    onBlur={() => commitServiceQuantity(usage)}
                                                                    onKeyDown={e => {
                                                                        if (e.key === 'Enter') e.currentTarget.blur();
                                                                    }}
                                                                />
                                                            </td>
                                                            <td className="px-3 py-2 text-right">{formatMoney(usage.amount)}</td>
                                                            <td className="px-3 py-2 text-right">
                                                                <button className="text-gray-400 hover:text-red-400" onClick={() => setServiceToRemove({ id: usage.id })}>&times;</button>
                                                            </td>
                                                        </tr>
                                                    )) : (
                                                        <tr>
                                                            <td colSpan={4} className="px-3 py-6 text-center text-gray-400 text-xs">Chưa có dịch vụ nào</td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>

                                        <div className="flex flex-col gap-1 text-right pt-3 border-t border-gray-200">
                                            <div className="text-xs text-gray-500">Tiền phòng: <span className="text-gray-700">{formatMoney(roomTotal)}</span> VND</div>
                                            <div className="text-xs text-gray-500">Tiền dịch vụ: <span className="text-gray-700">{formatMoney(servicesTotal)}</span> VND</div>
                                            {bill.extraLines.map((line) => (
                                                <div key={line.key} className="text-xs text-gray-500">{line.label}: <span className="text-gray-700">{formatMoney(line.amount)}</span> VND</div>
                                            ))}
                                            <div className="text-sm pt-2 mt-1 border-t border-gray-200/50">
                                                <span className="text-gray-500 uppercase mr-2 text-xs">Tổng thu khách:</span>
                                                <span className="font-bold text-orange-400">{formatMoney(totalAmount)} VND</span>
                                            </div>
                                        </div>
                                    </fieldset>
                                </TabsContent>
                            </Tabs>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-gray-200 mt-2">
                                <Button variant="outline" className="bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-blue-700" onClick={closeBookingDetails}>Đóng</Button>

                                <div className="flex flex-wrap gap-2 items-center">
                                    {!isEditingBooking ? (
                                        <>
                                            <Button variant="outline" className="bg-gray-50 border-teal-900/50 text-teal-400 hover:bg-teal-900/20" onClick={() => handlePrint('invoice')} disabled={!detailReady}>
                                                In Hóa đơn
                                            </Button>

                                            <Button variant="outline" className="bg-gray-50 border-teal-900/50 text-teal-400 hover:bg-teal-900/20" onClick={() => handlePrint('deposit')} disabled={!detailReady}>
                                                In Phiếu đặt cọc
                                            </Button>

                                            <Button variant="outline" className="bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-blue-700" onClick={(e) => { e.preventDefault(); startEditingBooking(); }}>
                                                Chỉnh sửa
                                            </Button>

                                            {(selectedBooking.status === 'CHECKED_IN') && (
                                                <Button variant="outline" className="bg-gray-50 text-violet-400 border-violet-900/50 hover:bg-violet-900/20" onClick={() => handleRequestCleaning()}>
                                                    Yêu cầu Dọn phòng
                                                </Button>
                                            )}

                                            {(selectedBooking.status === 'PENDING' || selectedBooking.status === 'CONFIRMED') && (
                                                <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCheckIn} disabled={isUpdating}>
                                                    Check-in
                                                </Button>
                                            )}

                                            {canCollectPayment && (
                                                <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={() => { setPaymentMethod('CASH'); setPaymentDialogOpen(true); }} disabled={!detailReady}>
                                                    Xác nhận thu tiền
                                                </Button>
                                            )}

                                            {selectedBooking.status === 'CHECKED_IN' && (
                                                <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={handleCheckout} disabled={isUpdating}>
                                                    Check-out trả phòng
                                                </Button>
                                            )}
                                        </>
                                    ) : (
                                        <>
                                            <Button variant="outline" className="bg-gray-50 border-red-900/50 text-red-400 hover:bg-red-900/20" onClick={() => handleCancelBooking()}>
                                                Hủy đơn
                                            </Button>
                                            <Button variant="outline" className="bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-blue-700" onClick={cancelEditingBooking}>Hủy</Button>
                                            <Button variant="secondary" className="bg-gray-100 text-gray-900 hover:bg-gray-200" onClick={() => handleSaveBookingEdit()} disabled={isUpdating}>Lưu thay đổi</Button>
                                        </>
                                    )}
                                </div>
                            </div>
                        </Card>
                    </div>
                )
            }

            {/* Collect remaining amount */}
            <Dialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen}>
                <DialogContent className="bg-white border-gray-200 text-gray-900 max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-gray-900">Xác nhận thu tiền</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 mt-2">
                        <div className="bg-gray-50 rounded-lg p-3 text-sm flex justify-between">
                            <span className="text-gray-500">Số tiền còn lại</span>
                            <span className="text-rose-500 font-bold">{formatMoney(remainingAmount)} VND</span>
                        </div>
                        <div className="space-y-2">
                            <label className="block text-xs text-gray-500 uppercase">Phương thức thanh toán</label>
                            <select
                                className="w-full bg-gray-50 border border-gray-200 rounded p-2 text-gray-900"
                                value={paymentMethod}
                                onChange={e => setPaymentMethod(e.target.value as PaymentMethod)}
                            >
                                {PAYMENT_METHOD_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <DialogFooter className="mt-4">
                        <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setPaymentDialogOpen(false)}>
                            Thoát
                        </Button>
                        <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleConfirmPayment} disabled={isAddingPayment || remainingAmount <= 0}>
                            Thu {formatMoney(remainingAmount)} VND
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Service Removal Alert Dialog */}
            <AlertDialog open={!!serviceToRemove} onOpenChange={(open) => !open && setServiceToRemove(null)}>
                <AlertDialogContent className="bg-white border-gray-200 text-gray-900">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Xóa dịch vụ</AlertDialogTitle>
                        <AlertDialogDescription className="text-gray-500">
                            Bạn có chắc chắn muốn xóa dịch vụ này khỏi Đặt phòng? Việc này không thể hoàn tác và doanh thu sẽ tự động được cập nhật.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="border-gray-200 bg-gray-50 text-gray-900 hover:bg-gray-100 hover:text-blue-700">Thoát</AlertDialogCancel>
                        <AlertDialogAction className="bg-red-600 hover:bg-red-700 text-white" onClick={() => {
                            if (serviceToRemove) {
                                handleRemoveServiceUsage(serviceToRemove.id);
                                setServiceToRemove(null);
                            }
                        }}>
                            Xác nhận xóa
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Cancel Booking Dialog */}
            <Dialog open={showCancelDialog} onOpenChange={(open) => { if (!open) setShowCancelDialog(false); }}>
                <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-gray-900">Hủy đặt phòng</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3 mt-2">
                        <p className="text-sm text-gray-500">Nhập lý do hủy phòng (tùy chọn):</p>
                        <Input
                            placeholder="VD: Khách yêu cầu hủy, sự cố..."
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            className="bg-white border-gray-200 text-gray-900"
                            onKeyDown={(e) => e.key === 'Enter' && confirmCancelBooking()}
                        />
                    </div>
                    <DialogFooter className="mt-4">
                        <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setShowCancelDialog(false)}>
                            Thoát
                        </Button>
                        <Button className="bg-red-600 hover:bg-red-700 text-white" onClick={confirmCancelBooking}>
                            Xác nhận hủy
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
