import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { format } from 'date-fns';

import { useRentalMutation } from '@/features/rentals/hooks/use-rentals';
import { useAuthStore } from '@/store/use-auth-store';
import { formatMoney } from '@/lib/format';
import type { Vehicle } from '@/features/rentals/types';
import { toast } from 'sonner';

const DATETIME_LOCAL = "yyyy-MM-dd'T'HH:mm";

interface BookingOption {
    id: string;
    status?: string;
    guest?: { name?: string; phone?: string };
    rooms?: {
        id?: string;
        roomType?: { name?: string };
        room?: { roomNumber?: string; roomType?: { name?: string } };
    }[];
}

interface RentalFormSource {
    id?: string;
    status?: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | string;
    vehicleId?: string;
    vehicleName?: string;
    plateNumber?: string;
    type?: string;
    provider?: string;
    bookingId?: string;
    guestName?: string;
    guestPhone?: string;
    startTime: string;
    endTime: string;
    pricePerDay?: number | string;
    notes?: string;
    vehicle?: { id?: string; name?: string; plateNumber?: string; type?: string; provider?: string; dailyPrice?: number };
}

const toBookingList = (bookings: unknown): BookingOption[] => {
    const wrapped = (bookings as { data?: unknown } | null)?.data;
    return (Array.isArray(wrapped) ? wrapped : (Array.isArray(bookings) ? bookings : [])) as BookingOption[];
};

// Builds the initial form state; called from state initializers/handlers, never during render.
const buildFormData = (rental?: RentalFormSource | null) => {
    if (rental) {
        return {
            vehicleId: rental.vehicleId || '',
            vehicleName: rental.vehicleName || rental.vehicle?.name || '',
            plateNumber: rental.plateNumber || rental.vehicle?.plateNumber || '',
            type: rental.type || rental.vehicle?.type || 'SCOOTER',
            provider: rental.provider || rental.vehicle?.provider || '',
            bookingId: rental.bookingId || '',
            guestName: rental.guestName || '',
            guestPhone: rental.guestPhone || '',
            startTime: format(new Date(rental.startTime), DATETIME_LOCAL),
            endTime: format(new Date(rental.endTime), DATETIME_LOCAL),
            pricePerDay: rental.pricePerDay?.toString() || '',
            notes: rental.notes || '',
        };
    }
    const now = Date.now();
    return {
        vehicleId: '',
        vehicleName: '',
        plateNumber: '',
        type: 'SCOOTER',
        provider: '',
        bookingId: '',
        guestName: '',
        guestPhone: '',
        startTime: format(new Date(now), DATETIME_LOCAL),
        endTime: format(new Date(now + 86400000), DATETIME_LOCAL),
        pricePerDay: '',
        notes: '',
    };
};

export function RentalModal({ isOpen, onClose, rental, vehicles = [], bookings, onSaved }: any) {
    const { createRental, updateRental } = useRentalMutation();
    const { activePropertyId } = useAuthStore();

    const [formData, setFormData] = useState(() => buildFormData(rental));
    const [loading, setLoading] = useState(false);

    // Reset the form whenever the dialog is (re)opened or a different rental is shown
    // (state adjustment during render instead of a setState-in-effect).
    const [lastInit, setLastInit] = useState({ rental, isOpen });
    if (lastInit.rental !== rental || lastInit.isOpen !== isOpen) {
        setLastInit({ rental, isOpen });
        setFormData(buildFormData(rental));
    }

    const fleetList = (Array.isArray(vehicles) ? vehicles : []) as Vehicle[];
    const selectableVehicles = fleetList.filter(
        (v) => v.status === 'AVAILABLE' || (rental?.vehicleId && v.id === rental.vehicleId),
    );

    const handleVehicleChange = (value: string) => {
        if (value === 'external') {
            setFormData((prev) => ({
                ...prev,
                vehicleId: '',
                ...(prev.vehicleId ? { vehicleName: '', plateNumber: '', provider: '', pricePerDay: '' } : {}),
            }));
            return;
        }
        const selected = fleetList.find((v) => v.id === value);
        if (!selected) return;
        setFormData((prev) => ({
            ...prev,
            vehicleId: selected.id,
            vehicleName: selected.name,
            plateNumber: selected.plateNumber,
            type: selected.type || 'SCOOTER',
            provider: selected.provider || '',
            pricePerDay: String(selected.dailyPrice ?? 0),
        }));
    };

    // Auto-fill guest name/phone from the selected booking
    const handleBookingChange = (bookingId: string) => {
        const b = bookingId !== 'none' ? toBookingList(bookings).find((x) => x.id === bookingId) : null;
        setFormData(prev => ({
            ...prev,
            bookingId,
            ...(b ? { guestName: b.guest?.name || '', guestPhone: b.guest?.phone || '' } : {}),
        }));
    };

    const startMs = new Date(formData.startTime).getTime();
    const endMs = new Date(formData.endTime).getTime();
    const estimatedDays =
        Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
            ? Math.max(1, Math.ceil((endMs - startMs) / (1000 * 60 * 60 * 24)))
            : 1;
    const estimatedTotal = estimatedDays * (parseFloat(formData.pricePerDay) || 0);

    const handleSubmit = async (e: any) => {
        e.preventDefault();
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
            toast.error('Thời gian kết thúc phải sau thời gian bắt đầu');
            return;
        }
        setLoading(true);
        try {
            const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
            if (!propertyId) {
                toast.error('Thiếu propertyId');
                return;
            }

            const bookingId = formData.bookingId && formData.bookingId !== 'none' ? formData.bookingId : undefined;
            const vehicleId = formData.vehicleId && formData.vehicleId !== 'external' ? formData.vehicleId : undefined;

            if (rental?.id) {
                await updateRental({
                    id: rental.id,
                    propertyId,
                    dto: {
                        ...(rental.status === 'ACTIVE' ? { vehicleId: vehicleId ?? null } : {}),
                        bookingId: bookingId ?? null,
                        vehicleName: formData.vehicleName,
                        plateNumber: formData.plateNumber || undefined,
                        type: formData.type as any,
                        provider: formData.provider || undefined,
                        guestName: formData.guestName,
                        guestPhone: formData.guestPhone || undefined,
                        pricePerDay: parseFloat(formData.pricePerDay) || 0,
                        startTime: new Date(formData.startTime).toISOString(),
                        endTime: new Date(formData.endTime).toISOString(),
                        notes: formData.notes || undefined,
                    },
                });
            } else {
                await createRental({
                    vehicleId,
                    bookingId,
                    vehicleName: formData.vehicleName,
                    plateNumber: formData.plateNumber || undefined,
                    type: formData.type as any,
                    provider: formData.provider || undefined,
                    guestName: formData.guestName,
                    guestPhone: formData.guestPhone || undefined,
                    pricePerDay: parseFloat(formData.pricePerDay) || 0,
                    startTime: new Date(formData.startTime).toISOString(),
                    endTime: new Date(formData.endTime).toISOString(),
                    notes: formData.notes || undefined,
                    propertyId,
                });
            }
            onSaved?.();
            onClose();
        } catch (error: any) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const isFleetVehicleSelected = !!formData.vehicleId;
    const canChangeVehicle = !rental || rental.status === 'ACTIVE';

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="sm:max-w-[520px] max-h-[90vh] overflow-y-auto bg-white border-gray-200 text-gray-900">
                <DialogHeader>
                    <DialogTitle>{rental ? 'Cập nhật Đơn thuê xe' : 'Tạo Đơn thuê xe'}</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4 py-2">
                    <div className="grid gap-2">
                        <Label className="text-gray-700">Chọn xe (Nội bộ / Đối tác ngoài)</Label>
                        <Select
                            value={formData.vehicleId || 'external'}
                            onValueChange={handleVehicleChange}
                            disabled={!canChangeVehicle}
                        >
                            <SelectTrigger className="bg-gray-50 border-gray-200 text-gray-900">
                                <SelectValue placeholder="Chọn xe từ đội xe hoặc nhập xe ngoài" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="external">Xe đối tác bên ngoài (nhập thủ công)</SelectItem>
                                {selectableVehicles.map((v) => (
                                    <SelectItem key={v.id} value={v.id}>
                                        {v.name} — {v.plateNumber} ({formatMoney(v.dailyPrice)}đ/ngày)
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Gán với Đặt phòng (tùy chọn)</Label>
                            <Select value={formData.bookingId || 'none'} onValueChange={handleBookingChange}>
                                <SelectTrigger className="bg-gray-50 border-gray-200 text-gray-900">
                                    <SelectValue placeholder="Chọn đơn đặt phòng" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">Không gán (Khách lẻ)</SelectItem>
                                    {toBookingList(bookings).map((b) => {
                                        const firstRoom = b.rooms?.[0];
                                        const roomTypeName = firstRoom?.roomType?.name || firstRoom?.room?.roomType?.name || '';
                                        const roomNumber = firstRoom?.room?.roomNumber;
                                        return (
                                            <SelectItem key={b.id} value={b.id}>
                                                {b.guest?.name}{roomTypeName ? ` - ${roomTypeName}` : ''}{roomNumber ? ` (P.${roomNumber})` : ''}
                                            </SelectItem>
                                        );
                                    })}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Loại xe</Label>
                            <Select
                                value={formData.type}
                                onValueChange={v => setFormData({ ...formData, type: v })}
                                disabled={isFleetVehicleSelected}
                            >
                                <SelectTrigger className="bg-gray-50 border-gray-200 text-gray-900">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="SCOOTER">Xe tay ga</SelectItem>
                                    <SelectItem value="MANUAL">Xe số</SelectItem>
                                    <SelectItem value="OTHER">Khác</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Tên xe / Hãng xe</Label>
                            <Input
                                value={formData.vehicleName}
                                onChange={e => setFormData({ ...formData, vehicleName: e.target.value })}
                                placeholder="Honda Vision..."
                                required
                                disabled={isFleetVehicleSelected}
                                className="bg-gray-50 border-gray-200 text-gray-900"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Biển số xe</Label>
                            <Input
                                value={formData.plateNumber}
                                onChange={e => setFormData({ ...formData, plateNumber: e.target.value })}
                                placeholder="29A-123.45"
                                disabled={isFleetVehicleSelected}
                                className="bg-gray-50 border-gray-200 text-gray-900"
                            />
                        </div>
                    </div>

                    {!isFleetVehicleSelected && (
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Nhà cung cấp (Bên thứ 3)</Label>
                            <Input
                                value={formData.provider}
                                onChange={e => setFormData({ ...formData, provider: e.target.value })}
                                placeholder="Tên đối tác gọi xe..."
                                className="bg-gray-50 border-gray-200 text-gray-900"
                            />
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Tên khách hàng</Label>
                            <Input
                                value={formData.guestName}
                                onChange={e => setFormData({ ...formData, guestName: e.target.value })}
                                required
                                disabled={!!formData.bookingId && formData.bookingId !== 'none'}
                                className="bg-gray-50 border-gray-200 text-gray-900"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Số điện thoại</Label>
                            <Input
                                value={formData.guestPhone}
                                onChange={e => setFormData({ ...formData, guestPhone: e.target.value })}
                                disabled={!!formData.bookingId && formData.bookingId !== 'none'}
                                className="bg-gray-50 border-gray-200 text-gray-900"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Bắt đầu từ</Label>
                            <Input
                                type="datetime-local"
                                value={formData.startTime}
                                onChange={e => setFormData({ ...formData, startTime: e.target.value })}
                                required
                                className="bg-gray-50 border-gray-200 text-gray-900"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Kết thúc lúc</Label>
                            <Input
                                type="datetime-local"
                                value={formData.endTime}
                                onChange={e => setFormData({ ...formData, endTime: e.target.value })}
                                required
                                className="bg-gray-50 border-gray-200 text-gray-900"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 items-end">
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Giá thỏa thuận (/ngày)</Label>
                            <Input
                                type="number"
                                min={0}
                                value={formData.pricePerDay}
                                onChange={e => setFormData({ ...formData, pricePerDay: e.target.value })}
                                required
                                className="bg-gray-50 border-gray-200 font-bold text-lg text-emerald-600"
                            />
                        </div>
                        <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-right">
                            <div className="text-xs text-gray-500">Dự kiến ({estimatedDays} ngày)</div>
                            <div className="text-base font-bold text-emerald-600">{formatMoney(estimatedTotal)}đ</div>
                        </div>
                    </div>

                    <div className="grid gap-2">
                        <Label className="text-gray-700">Ghi chú</Label>
                        <Input
                            value={formData.notes}
                            onChange={e => setFormData({ ...formData, notes: e.target.value })}
                            placeholder="Ghi chú thêm..."
                            className="bg-gray-50 border-gray-200 text-gray-900"
                        />
                    </div>

                    <DialogFooter className="pt-4">
                        <Button type="button" variant="outline" onClick={onClose} className="border-gray-200 text-gray-700 hover:bg-gray-100">
                            Hủy
                        </Button>
                        <Button type="submit" disabled={loading} className="bg-emerald-600 hover:bg-emerald-700 text-white min-w-[120px]">
                            {loading ? 'Đang lưu...' : (rental ? 'Lưu thay đổi' : 'Xác nhận Thuê')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
