'use client';

import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Bike, Plus, CheckCircle2, XCircle, Clock, Pencil, Wrench, RotateCcw } from 'lucide-react';
import { format } from 'date-fns';
import { RentalModal } from '@/components/rentals/rental-modal';

import { useRentals, useVehicles, useRentalMutation } from '@/features/rentals/hooks/use-rentals';
import type { Vehicle } from '@/features/rentals/types';
import { useAuthStore } from '@/store/use-auth-store';
import { useQuery } from '@tanstack/react-query';
import axiosInstance from '@/lib/axios';
import { useMounted } from '@/lib/use-mounted';
import { formatMoney } from '@/lib/format';
import { toast } from 'sonner';

const VEHICLE_TYPE_LABELS: Record<string, string> = {
    SCOOTER: 'Xe tay ga',
    MANUAL: 'Xe số',
    OTHER: 'Khác',
};

const VEHICLE_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
    AVAILABLE: { label: 'Sẵn sàng', className: 'bg-emerald-600 text-white' },
    RENTED: { label: 'Đang thuê', className: 'bg-blue-600 text-white' },
    MAINTENANCE: { label: 'Bảo trì', className: 'bg-amber-500 text-white' },
};

export default function RentalsPage() {
    const { activePropertyId: PROPERTY_ID } = useAuthStore();
    const { data: rentals = [], isLoading: rentalsLoading } = useRentals(PROPERTY_ID || '');
    const { data: vehicles = [], isLoading: vehiclesLoading } = useVehicles(PROPERTY_ID || '');
    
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

    const {
        createVehicle,
        updateVehicle,
        recordPickup,
        recordReturn,
        updateStatus,
        isSavingVehicle,
    } = useRentalMutation();

    const mounted = useMounted();

    // Reference time for "rented for N days"; refreshed every minute instead of calling Date.now() during render
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    // Modal states
    const [activeTab, setActiveTab] = useState('rentals');
    const [isRentalModalOpen, setIsRentalModalOpen] = useState(false);
    const [viewingRental, setViewingRental] = useState<any>(null);

    // Vehicle modal state
    const [isVehicleModalOpen, setIsVehicleModalOpen] = useState(false);
    const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
    const [vehicleForm, setVehicleForm] = useState({
        name: '',
        plateNumber: '',
        type: 'SCOOTER',
        provider: '',
        dailyPrice: '',
        status: 'AVAILABLE' as 'AVAILABLE' | 'RENTED' | 'MAINTENANCE',
    });

    const loading = rentalsLoading;

    const openCreateVehicle = () => {
        setEditingVehicle(null);
        setVehicleForm({
            name: '',
            plateNumber: '',
            type: 'SCOOTER',
            provider: '',
            dailyPrice: '',
            status: 'AVAILABLE',
        });
        setIsVehicleModalOpen(true);
    };

    const openEditVehicle = (vehicle: Vehicle) => {
        setEditingVehicle(vehicle);
        setVehicleForm({
            name: vehicle.name || '',
            plateNumber: vehicle.plateNumber || '',
            type: vehicle.type || 'SCOOTER',
            provider: vehicle.provider || '',
            dailyPrice: String(vehicle.dailyPrice ?? ''),
            status: vehicle.status || 'AVAILABLE',
        });
        setIsVehicleModalOpen(true);
    };

    const handleSaveVehicle = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!PROPERTY_ID) {
            toast.error('Thiếu propertyId');
            return;
        }
        if (!vehicleForm.name.trim() || !vehicleForm.plateNumber.trim()) {
            toast.error('Vui lòng nhập tên xe và biển số');
            return;
        }
        try {
            if (editingVehicle) {
                await updateVehicle({
                    id: editingVehicle.id,
                    propertyId: PROPERTY_ID,
                    dto: {
                        name: vehicleForm.name.trim(),
                        plateNumber: vehicleForm.plateNumber.trim(),
                        type: vehicleForm.type,
                        provider: vehicleForm.provider.trim() || undefined,
                        dailyPrice: Number(vehicleForm.dailyPrice) || 0,
                        ...(editingVehicle.status !== 'RENTED' && vehicleForm.status !== 'RENTED'
                            ? { status: vehicleForm.status }
                            : {}),
                    },
                });
            } else {
                await createVehicle({
                    propertyId: PROPERTY_ID,
                    name: vehicleForm.name.trim(),
                    plateNumber: vehicleForm.plateNumber.trim(),
                    type: vehicleForm.type,
                    provider: vehicleForm.provider.trim() || undefined,
                    dailyPrice: Number(vehicleForm.dailyPrice) || 0,
                });
            }
            setIsVehicleModalOpen(false);
        } catch (err) {
            console.error(err);
        }
    };

    const handleToggleVehicleMaintenance = async (vehicle: Vehicle) => {
        if (!PROPERTY_ID || vehicle.status === 'RENTED') return;
        const nextStatus = vehicle.status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE';
        try {
            await updateVehicle({
                id: vehicle.id,
                propertyId: PROPERTY_ID,
                dto: { status: nextStatus },
            });
        } catch (err) {
            console.error(err);
        }
    };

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
                    <Button variant="outline" onClick={openCreateVehicle}>
                        <Plus className="mr-2 h-4 w-4" /> Thêm xe mới
                    </Button>
                    <Button onClick={() => { setViewingRental(null); setIsRentalModalOpen(true); }} className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-500/10">
                        <Plus className="mr-2 h-4 w-4" /> Tạo đơn thuê mới
                    </Button>
                </div>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <TabsList>
                    <TabsTrigger value="rentals">Đơn thuê xe ({rentals.length})</TabsTrigger>
                    <TabsTrigger value="vehicles">Xe cho thuê ({vehicles.length})</TabsTrigger>
                </TabsList>

                <TabsContent value="rentals">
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
                                        const roomNumber = r.booking?.rooms?.[0]?.room?.roomNumber;

                                        return (
                                            <TableRow key={r.id} className="border-gray-200 hover:bg-gray-100/30 transition-colors">
                                                <TableCell>
                                                    <div className="flex flex-col">
                                                        <span className="font-semibold text-gray-900">{r.guestName || r.booking?.guest?.name}</span>
                                                        <span className="text-xs text-gray-400">{r.guestPhone || r.booking?.guest?.phone}</span>
                                                        {r.booking && (
                                                            <Badge variant="outline" className="w-fit mt-1 text-[10px] bg-blue-500/10 text-blue-500 border-blue-400/20">
                                                                {roomNumber ? `P.${roomNumber}` : r.booking.bookingCode || 'Booking'}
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
                                                    <div className="font-bold text-emerald-600">{formatMoney(r.totalAmount)}đ</div>
                                                    <div className="text-[10px] text-gray-400">({formatMoney(r.pricePerDay)}đ/ngày)</div>
                                                </TableCell>
                                                <TableCell>
                                                    {r.status === 'ACTIVE' && (
                                                        <Badge className={r.actualPickupTime ? "bg-blue-600" : "bg-gray-200 text-gray-800"}>
                                                            {r.actualPickupTime ? "Đang sử dụng" : "Chờ nhận xe"}
                                                        </Badge>
                                                    )}
                                                    {r.status === 'COMPLETED' && <Badge className="bg-emerald-600">Đã trả xe</Badge>}
                                                    {r.status === 'CANCELLED' && <Badge variant="destructive">Đã hủy</Badge>}
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <div className="flex justify-end gap-1">
                                                        {r.status !== 'CANCELLED' && (
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                title="Chỉnh sửa đơn thuê"
                                                                onClick={() => { setViewingRental(r); setIsRentalModalOpen(true); }}
                                                                className="h-8 text-gray-600 hover:text-gray-900"
                                                            >
                                                                <Pencil className="w-4 h-4" />
                                                            </Button>
                                                        )}
                                                        {r.status === 'ACTIVE' && (
                                                            <>
                                                                {!r.actualPickupTime ? (
                                                                    <Button size="sm" onClick={() => handleRecordPickup(r.id)} className="h-8 bg-blue-600 hover:bg-blue-700 text-white">
                                                                        Giao xe
                                                                    </Button>
                                                                ) : (
                                                                    <Button size="sm" onClick={() => handleRecordReturn(r.id)} className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white">
                                                                        Nhận lại xe
                                                                    </Button>
                                                                )}
                                                                <Button size="sm" variant="ghost" onClick={() => handleUpdateStatus(r.id, 'CANCELLED')} className="h-8 text-gray-400 hover:text-red-500">
                                                                    <XCircle className="w-4 h-4" />
                                                                </Button>
                                                            </>
                                                        )}
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="vehicles">
                    <Card className="bg-gray-50 border-gray-200">
                        <CardContent className="p-0">
                            <Table>
                                <TableHeader className="bg-gray-50">
                                    <TableRow className="border-gray-200 hover:bg-transparent">
                                        <TableHead className="text-gray-500">Biển số</TableHead>
                                        <TableHead className="text-gray-500">Tên xe</TableHead>
                                        <TableHead className="text-gray-500">Loại xe</TableHead>
                                        <TableHead className="text-gray-500">Nhà cung cấp</TableHead>
                                        <TableHead className="text-gray-500">Giá thuê / ngày</TableHead>
                                        <TableHead className="text-gray-500">Trạng thái</TableHead>
                                        <TableHead className="text-gray-500 text-right">Thao tác</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {vehiclesLoading ? (
                                        <TableRow className="border-gray-200"><TableCell colSpan={7} className="text-center py-8 text-gray-400">Đang tải...</TableCell></TableRow>
                                    ) : vehicles.length === 0 ? (
                                        <TableRow className="border-gray-200"><TableCell colSpan={7} className="text-center py-8 text-gray-400">Chưa có xe nào trong đội xe</TableCell></TableRow>
                                    ) : vehicles.map((v) => {
                                        const statusCfg = VEHICLE_STATUS_CONFIG[v.status] || { label: v.status, className: 'bg-gray-200 text-gray-800' };
                                        return (
                                            <TableRow key={v.id} className="border-gray-200 hover:bg-gray-100/30 transition-colors">
                                                <TableCell className="font-mono font-semibold text-gray-900">{v.plateNumber}</TableCell>
                                                <TableCell className="font-medium text-gray-800">{v.name}</TableCell>
                                                <TableCell className="text-gray-600">{VEHICLE_TYPE_LABELS[v.type] || v.type}</TableCell>
                                                <TableCell className="text-gray-500">{v.provider || 'Nội bộ'}</TableCell>
                                                <TableCell className="font-semibold text-emerald-600">{formatMoney(v.dailyPrice)}đ</TableCell>
                                                <TableCell>
                                                    <Badge className={statusCfg.className}>{statusCfg.label}</Badge>
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <div className="flex justify-end gap-1">
                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => openEditVehicle(v)}
                                                            className="h-8 text-gray-600 hover:text-gray-900"
                                                        >
                                                            <Pencil className="w-4 h-4 mr-1" />
                                                            Sửa
                                                        </Button>
                                                        {v.status !== 'RENTED' && (
                                                            <Button
                                                                size="sm"
                                                                variant="outline"
                                                                onClick={() => handleToggleVehicleMaintenance(v)}
                                                                disabled={isSavingVehicle}
                                                                className="h-8"
                                                            >
                                                                {v.status === 'MAINTENANCE' ? (
                                                                    <><RotateCcw className="w-3.5 h-3.5 mr-1" /> Mở lại</>
                                                                ) : (
                                                                    <><Wrench className="w-3.5 h-3.5 mr-1" /> Bảo trì</>
                                                                )}
                                                            </Button>
                                                        )}
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            <RentalModal
                isOpen={isRentalModalOpen}
                onClose={() => setIsRentalModalOpen(false)}
                rental={viewingRental}
                vehicles={vehicles}
                bookings={bookings}
                onSaved={() => {}}
            />

            <Dialog open={isVehicleModalOpen} onOpenChange={setIsVehicleModalOpen}>
                <DialogContent className="sm:max-w-[460px] bg-white border-gray-200 text-gray-900">
                    <DialogHeader>
                        <DialogTitle>{editingVehicle ? 'Cập nhật thông tin xe' : 'Thêm xe cho thuê'}</DialogTitle>
                    </DialogHeader>
                    <form onSubmit={handleSaveVehicle} className="space-y-4 py-2">
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label>Tên xe *</Label>
                                <Input
                                    value={vehicleForm.name}
                                    onChange={(e) => setVehicleForm((f) => ({ ...f, name: e.target.value }))}
                                    placeholder="Honda Vision 2024"
                                    required
                                />
                            </div>
                            <div className="grid gap-2">
                                <Label>Biển số *</Label>
                                <Input
                                    value={vehicleForm.plateNumber}
                                    onChange={(e) => setVehicleForm((f) => ({ ...f, plateNumber: e.target.value }))}
                                    placeholder="59X1-123.45"
                                    required
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label>Loại xe</Label>
                                <Select
                                    value={vehicleForm.type}
                                    onValueChange={(v) => setVehicleForm((f) => ({ ...f, type: v }))}
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="SCOOTER">Xe tay ga</SelectItem>
                                        <SelectItem value="MANUAL">Xe số</SelectItem>
                                        <SelectItem value="OTHER">Khác</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="grid gap-2">
                                <Label>Giá thuê / ngày (VNĐ) *</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    value={vehicleForm.dailyPrice}
                                    onChange={(e) => setVehicleForm((f) => ({ ...f, dailyPrice: e.target.value }))}
                                    placeholder="150000"
                                    required
                                />
                            </div>
                        </div>

                        <div className="grid gap-2">
                            <Label>Nhà cung cấp / Ghi chú đội xe</Label>
                            <Input
                                value={vehicleForm.provider}
                                onChange={(e) => setVehicleForm((f) => ({ ...f, provider: e.target.value }))}
                                placeholder="Để trống nếu là xe nội bộ"
                            />
                        </div>

                        {editingVehicle && (
                            <div className="grid gap-2">
                                <Label>Trạng thái</Label>
                                <Select
                                    value={vehicleForm.status}
                                    onValueChange={(v) => setVehicleForm((f) => ({ ...f, status: v as any }))}
                                    disabled={editingVehicle.status === 'RENTED'}
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="AVAILABLE">Sẵn sàng</SelectItem>
                                        <SelectItem value="MAINTENANCE">Bảo trì</SelectItem>
                                        {editingVehicle.status === 'RENTED' && (
                                            <SelectItem value="RENTED">Đang thuê</SelectItem>
                                        )}
                                    </SelectContent>
                                </Select>
                                {editingVehicle.status === 'RENTED' && (
                                    <p className="text-xs text-gray-500">
                                        Xe đang có đơn thuê hoạt động; hoàn tất hoặc huỷ đơn trước khi đổi trạng thái.
                                    </p>
                                )}
                            </div>
                        )}

                        <DialogFooter className="pt-2">
                            <Button type="button" variant="outline" onClick={() => setIsVehicleModalOpen(false)}>
                                Hủy
                            </Button>
                            <Button type="submit" disabled={isSavingVehicle} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                                {isSavingVehicle ? 'Đang lưu...' : (editingVehicle ? 'Lưu thay đổi' : 'Thêm xe')}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}
