'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { format, subDays, addDays, startOfDay } from 'date-fns';
import { vi } from 'date-fns/locale';
import { BookUser, Calendar as CalendarIcon, Download, Users } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import axiosInstance from '@/lib/axios';
import { useAuthStore } from '@/store/use-auth-store';

export default function GuestsPage() {
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
    const defaultTomorrow = addDays(new Date(), 1);
    const [selectedDate, setSelectedDate] = useState<Date>(defaultTomorrow);
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

    // Mặc định luôn là: hqua, hôm nay, ngày được chọn (có thể là ngày mai, hoặc xa hơn)
    const yesterday = startOfDay(subDays(new Date(), 1));
    const today = startOfDay(new Date());

    // Fetch window = min/max of yesterday, today, selectedDate (date-only, interpreted as whole days server-side)
    const windowDates = [yesterday, today, startOfDay(selectedDate)].map(d => d.getTime());
    const windowStart = format(new Date(Math.min(...windowDates)), 'yyyy-MM-dd');
    const windowEnd = format(new Date(Math.max(...windowDates)), 'yyyy-MM-dd');

    const { data: rooms = [], isLoading: loadingRooms } = useQuery({
        queryKey: ['rooms', propertyId, 'guest-board', sortOrder],
        queryFn: async () => {
            const res = await axiosInstance.get('/rooms', {
                params: { propertyId, limit: 1000, sortOrder },
            });
            const roomsData: unknown = res.data;
            return (Array.isArray(roomsData) ? roomsData : (roomsData as { data?: unknown[] } | null)?.data || []) as any[];
        },
        enabled: !!propertyId,
    });

    const { data: bookings = [], isLoading: loadingBookings } = useQuery({
        queryKey: ['bookings', propertyId, { startDate: windowStart, endDate: windowEnd }],
        queryFn: async () => {
            const res = await axiosInstance.get('/bookings', {
                params: { propertyId, startDate: windowStart, endDate: windowEnd },
            });
            const bookingsData: unknown = res.data;
            return (Array.isArray(bookingsData) ? bookingsData : (bookingsData as { data?: unknown[] } | null)?.data || []) as any[];
        },
        enabled: !!propertyId,
    });

    const loading = loadingRooms || loadingBookings;

    const isBookingInDate = (booking: any, dateToCheck: Date) => {
        // Bookings are typically start from checkIn 14:00 to checkOut 12:00
        // A guest is staying on a `dateToCheck` (from 0:00 to 23:59) if:
        // checkIn is before or equal to the end of that date
        // AND checkOut is after or equal to the start of that date (meaning they leave on that day or later)
        // Usually, if they leave exactly on dateToCheck, they are considered staying that morning. 
        // But if we want strictly staying overnight, we might exclude checkOut == dateToCheck.
        // Let's use simple overlap: dateToCheck is between checkIn and checkOut.

        const cIn = startOfDay(new Date(booking.checkIn));
        const cOut = startOfDay(new Date(booking.checkOut));
        const target = startOfDay(dateToCheck);

        if (booking.status === 'CANCELLED' || booking.status === 'NO_SHOW') return false;

        // The guest is present on `target` day if they checked in on or before target, 
        // and checkout is strictly after target (they stay the night), 
        // OR if checkout is on target day (they was there in the morning).
        // Standard view: display if target >= cIn && target <= cOut.
        if (target >= cIn && target <= cOut) {
            return true;
        }
        return false;
    };

    /** Every booking of the room on that day — on a turnover day the leaving guest comes first. */
    const getBookingsForRoomDate = (roomId: string, date: Date) =>
        bookings
            .filter((b) => b.bookingRooms?.some((br: any) => br.roomId === roomId) && isBookingInDate(b, date))
            .sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime());

    const getStayStatus = (booking: any, date: Date) => {
        const cIn = startOfDay(new Date(booking.checkIn));
        const cOut = startOfDay(new Date(booking.checkOut));
        const target = startOfDay(date);

        const isCheckInDay = target.getTime() === cIn.getTime();
        const isCheckOutDay = target.getTime() === cOut.getTime();
        const label = isCheckOutDay
            ? 'Khách trả phòng'
            : isCheckInDay
                ? 'Khách đến'
                : 'Đang lưu trú';

        return { isCheckInDay, isCheckOutDay, label };
    };

    const sortedRooms = useMemo(
        () =>
            [...rooms].sort((a, b) => {
                const nameA = a.roomNumber || a.name || '';
                const nameB = b.roomNumber || b.name || '';
                const order = nameA.localeCompare(nameB, undefined, { numeric: true });
                return sortOrder === 'asc' ? order : -order;
            }),
        [rooms, sortOrder],
    );

    const handleExportCsv = () => {
        const formatBookingsCell = (roomId: string, date: Date) => {
            const list = getBookingsForRoomDate(roomId, date);
            if (list.length === 0) return 'Trống';
            return list
                .map((booking) => {
                    const guestName = booking.guest?.name || 'Khách lẻ';
                    const { label } = getStayStatus(booking, date);
                    const code = booking.code || booking.bookingCode;
                    return code ? `${guestName} (${label} - ${code})` : `${guestName} (${label})`;
                })
                .join('; ');
        };

        const escapeCsv = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;

        const headers = [
            'Phòng',
            'Loại phòng',
            `Hôm qua (${format(yesterday, 'dd/MM/yyyy')})`,
            `Hôm nay (${format(today, 'dd/MM/yyyy')})`,
            `Ngày chọn (${format(selectedDate, 'dd/MM/yyyy')})`,
        ];

        const rows = sortedRooms.map((room) => [
            room.roomNumber || room.name || '',
            room.roomType?.name || '---',
            formatBookingsCell(room.id, yesterday),
            formatBookingsCell(room.id, today),
            formatBookingsCell(room.id, selectedDate),
        ]);

        const csvContent =
            '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `khach-luu-tru-${format(today, 'yyyy-MM-dd')}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const DayBookings = ({ bookings: list, date }: { bookings: Array<{ id: string }>, date: Date }) =>
        list.length === 0 ? (
            <StatusBadge booking={undefined} date={date} />
        ) : (
            <div className="flex flex-col gap-1">
                {list.map((booking) => <StatusBadge key={booking.id} booking={booking} date={date} />)}
            </div>
        );

    const StatusBadge = ({ booking, date }: { booking: any, date: Date }) => {
        if (!booking) return <div className="text-gray-400 text-sm italic">- Trống -</div>;

        const { isCheckInDay, isCheckOutDay, label } = getStayStatus(booking, date);
        const guestName = booking.guest?.name || 'Khách lẻ';

        return (
            <div className={cn(
                "p-2 rounded border text-xs flex flex-col gap-1 w-full",
                isCheckOutDay ? "bg-orange-500/10 border-orange-500/20 text-orange-400" :
                    isCheckInDay ? "bg-blue-500/10 border-blue-500/20 text-blue-400" :
                        "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
            )}>
                <span className="font-semibold text-gray-900 truncate" title={guestName}>{guestName}</span>
                <span className="opacity-80">{label}</span>
                <span className="opacity-60 hidden sm:inline-block truncate">{booking.code}</span>
            </div>
        );
    };

    const targetDateLabel = format(selectedDate, 'dd/MM/yyyy');

    // Sort logic locally if API doesn't fully support sort on included relations.
    // The API /rooms returns rooms ordered by createdAt by default or by room name. 
    // We already passed sortOrder to the API.

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        <Users className="w-6 h-6 text-emerald-500" />
                        Danh sách Khách lưu trú
                    </h1>
                    <p className="text-gray-500 mt-1">Theo dõi trạng thái phòng của hôm qua, hôm nay và ngày tùy chọn.</p>
                </div>

                <div className="flex items-center gap-3">
                    <Select value={sortOrder} onValueChange={(v: any) => setSortOrder(v)}>
                        <SelectTrigger className="w-[180px] bg-gray-50 border-gray-200 text-gray-700">
                            <SelectValue placeholder="Sắp xếp" />
                        </SelectTrigger>
                        <SelectContent className="bg-gray-50 border-gray-200 text-gray-900">
                            <SelectItem value="asc">Sắp xếp tên tăng dần (A-Z)</SelectItem>
                            <SelectItem value="desc">Sắp xếp tên giảm dần (Z-A)</SelectItem>
                        </SelectContent>
                    </Select>

                    <Button
                        variant="outline"
                        className="border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-600"
                        onClick={handleExportCsv}
                        disabled={loading || sortedRooms.length === 0}
                    >
                        <Download className="w-4 h-4 mr-2" />
                        Xuất Excel
                    </Button>
                </div>
            </div>

            <Card className="bg-white border-zinc-900">
                <CardContent className="p-0">
                    <div className="overflow-x-auto rounded-lg border border-zinc-900 custom-scrollbar">
                        <table className="w-full text-left border-collapse min-w-[700px]">
                            <thead>
                                <tr className="border-b border-gray-200 bg-gray-50">
                                    <th className="p-4 text-sm font-medium text-gray-600 w-[20%] border-r border-gray-200">
                                        LOẠI - PHÒNG
                                    </th>
                                    <th className="p-4 text-sm font-medium text-gray-600 w-[26%] border-r border-gray-200">
                                        <div className="flex flex-col">
                                            <span className="text-gray-500 uppercase text-xs font-bold mb-1 tracking-wider">Hôm qua</span>
                                            <span className="text-gray-700 bg-gray-100/80 px-2 py-1 rounded inline-block w-max">
                                                {format(yesterday, 'dd/MM/yyyy')}
                                            </span>
                                        </div>
                                    </th>
                                    <th className="p-4 text-sm font-medium text-gray-600 w-[26%] border-r border-gray-200">
                                        <div className="flex flex-col">
                                            <span className="text-emerald-400 uppercase text-xs font-bold mb-1 tracking-wider">Hôm nay</span>
                                            <span className="text-emerald-700 bg-emerald-500/20 px-2 py-1 rounded inline-block w-max">
                                                {format(today, 'dd/MM/yyyy')}
                                            </span>
                                        </div>
                                    </th>
                                    <th className="p-4 text-sm font-medium text-gray-600 w-[28%]">
                                        <div className="flex flex-col">
                                            <span className="text-blue-400 uppercase text-xs font-bold mb-1 tracking-wider flex items-center justify-between">
                                                Ngày chọn (Mặc định NT)
                                            </span>
                                            <Popover>
                                                <PopoverTrigger asChild>
                                                    <Button variant="outline" className={cn(
                                                        "w-full justify-start text-left font-normal bg-gray-100 hover:bg-gray-200 border-gray-300 text-gray-700 h-8 mt-1",
                                                        !selectedDate && "text-muted-foreground"
                                                    )}>
                                                        <CalendarIcon className="mr-2 h-4 w-4 text-blue-400" />
                                                        {selectedDate ? format(selectedDate, "dd/MM/yyyy (EEEE)", { locale: vi }) : <span>Chọn ngày</span>}
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-auto p-0 bg-gray-50 border-gray-200">
                                                    <Calendar
                                                        mode="single"
                                                        selected={selectedDate}
                                                        onSelect={(d) => d && setSelectedDate(d)}
                                                        initialFocus
                                                        className="bg-gray-50 text-gray-900"
                                                    />
                                                </PopoverContent>
                                            </Popover>
                                        </div>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td colSpan={4} className="p-8 text-center text-gray-400">
                                            <div className="animate-pulse flex flex-col items-center">
                                                <div className="h-8 w-8 rounded-full border-4 border-t-blue-500 border-gray-200 animate-spin mb-4" />
                                                Đang tải dữ liệu phòng và khách...
                                            </div>
                                        </td>
                                    </tr>
                                ) : rooms.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="p-8 text-center text-gray-400">
                                            Chưa có phòng nào hoặc bị lỗi.
                                        </td>
                                    </tr>
                                ) : (
                                    sortedRooms.map((room) => {
                                            const bYest = getBookingsForRoomDate(room.id, yesterday);
                                            const bTod = getBookingsForRoomDate(room.id, today);
                                            const bSel = getBookingsForRoomDate(room.id, selectedDate);

                                            return (
                                                <tr key={room.id} className="border-b border-gray-200/50 hover:bg-gray-50/30 transition-colors">
                                                    <td className="p-4 align-top border-r border-gray-200/50">
                                                        <div className="flex items-center gap-3">
                                                            <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-500 shrink-0">
                                                                <BookUser size={18} />
                                                            </div>
                                                            <div>
                                                                <div className="font-semibold text-gray-900">{room.roomNumber || room.name}</div>
                                                                <div className="text-xs text-gray-400">{room.roomType?.name || '---'}</div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="p-4 align-top border-r border-gray-200/50">
                                                        <DayBookings bookings={bYest} date={yesterday} />
                                                    </td>
                                                    <td className="p-4 align-top border-r border-gray-200/50 bg-emerald-950/5">
                                                        <DayBookings bookings={bTod} date={today} />
                                                    </td>
                                                    <td className="p-4 align-top bg-blue-950/5">
                                                        <DayBookings bookings={bSel} date={selectedDate} />
                                                    </td>
                                                </tr>
                                            );
                                        })
                                )}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
