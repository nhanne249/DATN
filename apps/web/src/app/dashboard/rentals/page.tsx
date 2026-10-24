'use client';

import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Bike, Plus, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { format } from 'date-fns';
import { RentalModal } from '@/components/rentals/rental-modal';

import { useRentals, useVehicles, useRentalMutation } from '@/features/rentals/hooks/use-rentals';
import { useAuthStore } from '@/store/use-auth-store';
import { useQuery } from '@tanstack/react-query';
import axiosInstance from '@/lib/axios';
import { useMounted } from '@/lib/use-mounted';
import { formatMoney } from '@/lib/format';

export default function RentalsPage() {
    const { activePropertyId: PROPERTY_ID } = useAuthStore();
    const { data: rentals = [], isLoading: rentalsLoading } = useRentals(PROPERTY_ID || '');
    const { data: vehicles = [] } = useVehicles(PROPERTY_ID || '');
    
    // We still need bookings for the modal, but let's use a hook or simple fetch for now
    // Ideally, bookings should have its own hook
    const { data: bookings = [] } = useQuery({
        queryKey: ['bookings', PROPERTY_ID || '', 'rentals'],
        queryFn: async () => {
            const res = await axiosInstance.get('/bookings', { params: { propertyId: PROPERTY_ID } });
            return res.data;
        },
        // Without a property the API would return bookings of every property (admin)
        enabled: !!PROPERTY_ID,
    });

    const { recordPickup, recordReturn, updateStatus } = useRentalMutation();

    const mounted = useMounted();

    // Reference time for "rented for N days"; refreshed every minute instead of calling Date.now() during render
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    // Modal states
    const [isRentalModalOpen, setIsRentalModalOpen] = useState(false);
    const [viewingRental, setViewingRental] = useState<any>(null);

    const loading = rentalsLoading;

    const handleUpdateStatus = async (id: string, status: string) => {
        try {
            await updateStatus({ id, status });
        } catch (e) {
            console.error(e);
        }
    };

    const handleRecordPickup = async (id: string) => {
        try {
            await recordPickup(id);
        } catch (e) {
            console.error(e);
        }
    };

    const handleRecordReturn = async (id: string) => {
        try {
            await recordReturn(id);
        } catch (e) {
            console.error(e);
        }
    };

    if (!mounted) return null;

    return (
        <div className="flex-1 space-y-6 p-8 pt-6">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight text-gray-900 flex items-center gap-2">
                        <Bike className="w-8 h-8 text-emerald-500" />
                        Quản lý Thuê xe
                    </h2>
                    <p className="text-gray-500 mt-1">
                        Ghi nhận các đơn thuê xe từ đối tác hoặc xe nội bộ.
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button onClick={() => { setViewingRental(null); setIsRentalModalOpen(true); }} className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-500/10">
                        <Plus className="mr-2 h-4 w-4" /> Tạo đơn thuê mới
                    </Button>
                </div>
            </div>

            {/* RENTALS LIST */}
            <div className="mt-6">
                <Card className="bg-gray-50 border-gray-200">
                    <CardContent className="p-0">
                        <Table>
                            <TableHeader className="bg-gray-50">
                                <TableRow className="border-gray-200 hover:bg-transparent">
                                    <TableHead className="text-gray-500">Khách hàng</TableHead>
                                    <TableHead className="text-gray-500">Phương tiện</TableHead>
                                    <TableHead className="text-gray-500">Thời gian dự kiến</TableHead>
                                    <TableHead className="text-gray-500">Thực tế / Đã thuê</TableHead>
                                    <TableHead className="text-gray-500">Tiền thuê</TableHead>
                                    <TableHead className="text-gray-500">Trạng thái</TableHead>
                                    <TableHead className="text-gray-500 text-right">Thao tác</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {loading ? (
                                    <TableRow className="border-gray-200"><TableCell colSpan={7} className="text-center py-8 text-gray-400">Đang tải...</TableCell></TableRow>
                                ) : rentals.length === 0 ? (
                                    <TableRow className="border-gray-200"><TableCell colSpan={7} className="text-center py-8 text-gray-400">Chưa có đơn thuê nào</TableCell></TableRow>
                                ) : rentals.map(r => {
                                    const rentedHours = r.actualPickupTime ? Math.floor((now - new Date(r.actualPickupTime).getTime()) / (1000 * 60 * 60)) : 0;
                                    const rentedDays = Math.ceil(rentedHours / 24) || 0;

                                    return (
                                        <TableRow key={r.id} className="border-gray-200 hover:bg-gray-100/30 transition-colors">
                                            <TableCell>
                                                <div className="flex flex-col">
                                                    <span className="font-semibold text-gray-900">{r.guestName || r.booking?.guest?.name}</span>
                                                    <span className="text-xs text-gray-400">{r.guestPhone || r.booking?.guest?.phone}</span>
                                                    {r.booking && (
                                                        <Badge variant="outline" className="w-fit mt-1 text-[10px] bg-blue-500/10 text-blue-400 border-blue-400/20">
                                                            P.{r.booking.bookingRooms?.[0]?.room?.roomNumber}
                                                        </Badge>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="flex flex-col">
                                                    <span className="text-gray-700 font-medium">{r.vehicleName || r.vehicle?.name}</span>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-mono text-gray-400">{r.plateNumber || r.vehicle?.plateNumber}</span>
                                                        {(r.provider || r.vehicle?.provider) && (
                                                            <span className="text-[10px] text-gray-400 bg-gray-100 px-1 rounded">
                                                                {r.provider || r.vehicle?.provider}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="text-xs text-gray-600">
                                                    <div className="flex items-center gap-1 opacity-60"><Clock className="w-3 h-3" /> {format(new Date(r.startTime), 'dd/MM HH:mm')}</div>
                                                    <div className="flex items-center gap-1 opacity-60"><Clock className="w-3 h-3 " /> {format(new Date(r.endTime), 'dd/MM HH:mm')}</div>
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="text-xs space-y-1">
                                                    {r.actualPickupTime && (
                                                        <div className="flex items-center gap-1 text-blue-400"><CheckCircle2 className="w-3 h-3" /> Nhận: {format(new Date(r.actualPickupTime), 'dd/MM HH:mm')}</div>
                                                    )}
                                                    {r.actualReturnTime && (
                                                        <div className="flex items-center gap-1 text-emerald-400"><CheckCircle2 className="w-3 h-3" /> Trả: {format(new Date(r.actualReturnTime), 'dd/MM HH:mm')}</div>
                                                    )}
                                                    {r.actualPickupTime && !r.actualReturnTime && (
                                                        <div className="text-[10px] text-orange-400 bg-orange-400/10 px-1.5 py-0.5 rounded w-fit italic">
                                                            Đã thuê: {rentedHours} giờ (~{rentedDays} ngày)
                                                        </div>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="font-bold text-emerald-400">{formatMoney(r.totalAmount)}đ</div>
                                                <div className="text-[10px] text-gray-400">({formatMoney(r.pricePerDay)}đ/ngày)</div>
                                            </TableCell>
                                            <TableCell>
                                                {r.status === 'ACTIVE' && (
                                                    <Badge className={r.actualPickupTime ? "bg-blue-600" : "bg-gray-200"}>
                                                        {r.actualPickupTime ? "Đang sử dụng" : "Chờ nhận xe"}
                                                    </Badge>
                                                )}
                                                {r.status === 'COMPLETED' && <Badge className="bg-emerald-600">Đã trả xe</Badge>}
                                                {r.status === 'CANCELLED' && <Badge variant="destructive">Đã hủy</Badge>}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                {r.status === 'ACTIVE' && (
                                                    <div className="flex justify-end gap-1">
                                                        {!r.actualPickupTime ? (
                                                            <Button size="sm" onClick={() => handleRecordPickup(r.id)} className="h-8 bg-blue-600 hover:bg-blue-700">
                                                                Giao xe
                                                            </Button>
                                                        ) : (
                                                            <Button size="sm" onClick={() => handleRecordReturn(r.id)} className="h-8 bg-emerald-600 hover:bg-emerald-700">
                                                                Nhận lại xe
                                                            </Button>
                                                        )}
                                                        <Button size="sm" variant="ghost" onClick={() => handleUpdateStatus(r.id, 'CANCELLED')} className="h-8 text-gray-400 hover:text-red-400">
                                                            <XCircle className="w-4 h-4" />
                                                        </Button>
                                                    </div>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            </div>

            <RentalModal
                isOpen={isRentalModalOpen}
                onClose={() => setIsRentalModalOpen(false)}
                rental={viewingRental}
                vehicles={vehicles}
                bookings={bookings}
                    onSaved={() => {}}
            />
        </div>
    );
}
