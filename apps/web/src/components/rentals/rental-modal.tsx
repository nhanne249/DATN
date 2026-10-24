import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { format } from 'date-fns';

import { useRentalMutation } from '@/features/rentals/hooks/use-rentals';
import { useAuthStore } from '@/store/use-auth-store';
import { toast } from 'sonner';

const DATETIME_LOCAL = "yyyy-MM-dd'T'HH:mm";

interface BookingOption {
    id: string;
    guest?: { name?: string; phone?: string };
    bookingRooms?: { roomType?: { name?: string }; room?: { roomNumber?: string } }[];
}

interface RentalFormSource {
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
    vehicle?: { name?: string; plateNumber?: string; type?: string; provider?: string };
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

export function RentalModal({ isOpen, onClose, rental, vehicles, bookings, onSaved }: any) {
    const { createRental } = useRentalMutation() as any;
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

    // Auto-fill guest name/phone from the selected booking
    const handleBookingChange = (bookingId: string) => {
        const b = bookingId !== 'none' ? toBookingList(bookings).find((x) => x.id === bookingId) : null;
        setFormData(prev => ({
            ...prev,
            bookingId,
            ...(b ? { guestName: b.guest?.name || '', guestPhone: b.guest?.phone || '' } : {}),
        }));
    };

    const handleSubmit = async (e: any) => {
        e.preventDefault();
        setLoading(true);
        try {
            const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
            if (!propertyId) {
                toast.error('Thiếu propertyId');
                return;
            }

            const payload = {
                vehicleId: (formData.vehicleId && formData.vehicleId !== 'none') ? formData.vehicleId : undefined,
                bookingId: (formData.bookingId && formData.bookingId !== 'none') ? formData.bookingId : undefined,
                vehicleName: formData.vehicleName,
                plateNumber: formData.plateNumber,
                type: formData.type as any,
                provider: formData.provider,
                guestName: formData.guestName,
                guestPhone: formData.guestPhone,
                pricePerDay: parseFloat(formData.pricePerDay) || 0,
                startTime: new Date(formData.startTime).toISOString(),
                endTime: new Date(formData.endTime).toISOString(),
                notes: formData.notes,
                totalAmount: (parseFloat(formData.pricePerDay) || 0), // Default 1 day for now
                propertyId,
            };

            if (rental) {
                // Not implemented backend update for full rental yet, using status update if needed
                // or we can add updateRental to service/hook
                toast.info('Tính năng cập nhật thông tin đơn thuê đang được phát triển');
            } else {
                await createRental(payload as any);
                onSaved();
                onClose();
            }
        } catch (error: any) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="sm:max-w-[500px] bg-white border-gray-200 text-gray-900">
                <DialogHeader>
                    <DialogTitle>{rental ? 'Chi tiết Đơn thuê' : 'Tạo Đơn thuê xe'}</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4 py-4">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Gán với Đặt phòng (tùy chọn)</Label>
                            <Select value={formData.bookingId} onValueChange={handleBookingChange}>
                                <SelectTrigger className="bg-gray-50 border-gray-200 text-white">
                                    <SelectValue placeholder="Chọn đơn đặt phòng" />
                                </SelectTrigger>
                                <SelectContent className="bg-gray-50 border-gray-200 text-white">
                                    <SelectItem value="none">Không gán</SelectItem>
                                    {toBookingList(bookings).map((b) => (
                                        <SelectItem key={b.id} value={b.id}>
                                            {b.guest?.name} - {b.bookingRooms?.[0]?.roomType?.name} (P.{b.bookingRooms?.[0]?.room?.roomNumber})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Loại xe</Label>
                            <Select value={formData.type} onValueChange={v => setFormData({ ...formData, type: v })}>
                                <SelectTrigger className="bg-gray-50 border-gray-200 text-white">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-gray-50 border-gray-200 text-white">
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
                                className="bg-gray-50 border-gray-200 text-white"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Biển số xe</Label>
                            <Input
                                value={formData.plateNumber}
                                onChange={e => setFormData({ ...formData, plateNumber: e.target.value })}
                                placeholder="29A-123.45"
                                className="bg-gray-50 border-gray-200 text-white"
                            />
                        </div>
                    </div>

                    <div className="grid gap-2">
                        <Label className="text-gray-700">Nhà cung cấp (Bên thứ 3)</Label>
                        <Input
                            value={formData.provider}
                            onChange={e => setFormData({ ...formData, provider: e.target.value })}
                            placeholder="Tên đối tác gọi xe..."
                            className="bg-gray-50 border-gray-200 text-white"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Tên khách hàng</Label>
                            <Input
                                value={formData.guestName}
                                onChange={e => setFormData({ ...formData, guestName: e.target.value })}
                                required
                                disabled={!!formData.bookingId && formData.bookingId !== 'none'}
                                className="bg-gray-50 border-gray-200 text-white"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Số điện thoại</Label>
                            <Input
                                value={formData.guestPhone}
                                onChange={e => setFormData({ ...formData, guestPhone: e.target.value })}
                                disabled={!!formData.bookingId && formData.bookingId !== 'none'}
                                className="bg-gray-50 border-gray-200 text-white"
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
                                className="bg-gray-50 border-gray-200 text-white"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-gray-700">Kết thúc lúc</Label>
                            <Input
                                type="datetime-local"
                                value={formData.endTime}
                                onChange={e => setFormData({ ...formData, endTime: e.target.value })}
                                required
                                className="bg-gray-50 border-gray-200 text-white"
                            />
                        </div>
                    </div>

                    <div className="grid gap-2">
                        <Label className="text-gray-700">Giá thỏa thuận (/ngày)</Label>
                        <Input
                            type="number"
                            value={formData.pricePerDay}
                            onChange={e => setFormData({ ...formData, pricePerDay: e.target.value })}
                            required
                            className="bg-gray-50 border-gray-200 text-white font-bold text-lg text-emerald-400"
                        />
                    </div>

                    <div className="grid gap-2">
                        <Label className="text-gray-700">Ghi chú</Label>
                        <Input
                            value={formData.notes}
                            onChange={e => setFormData({ ...formData, notes: e.target.value })}
                            placeholder="Ghi chú thêm..."
                            className="bg-gray-50 border-gray-200 text-white"
                        />
                    </div>

                    <DialogFooter className="pt-4">
                        <Button type="button" variant="outline" onClick={onClose} className="border-gray-200 text-white hover:bg-gray-100">
                            Hủy
                        </Button>
                        <Button type="submit" disabled={loading} className="bg-emerald-600 hover:bg-emerald-700 min-w-[120px]">
                            {loading ? 'Đang lưu...' : (rental ? 'Lưu thay đổi' : 'Xác nhận Thuê')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
