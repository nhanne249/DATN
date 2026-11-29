'use client';

import React, { useState, useEffect } from 'react';
import {
    Search,
    Filter,
    Plus,
    MoreHorizontal,
    Mail,
    Phone,
    Star,
    History,
    FileText
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from '@/components/ui/dialog';
import { format } from 'date-fns';
import { useAuthStore } from '@/store/use-auth-store';
import { useGuests, useGuestMutation } from '@/features/guest/hooks/use-guests';
import { toast } from 'sonner';

export default function CustomersPage() {
    const { activePropertyId: propertyId } = useAuthStore();
    const { data: guests = [], isLoading: loading } = useGuests(propertyId || '');
    const { createGuest, updateGuest, removeGuest } = useGuestMutation(propertyId || '');

    const [searchQuery, setSearchQuery] = useState('');

    // Modals state
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
    const [selectedGuest, setSelectedGuest] = useState<any>(null);
    const [guestHistory, setGuestHistory] = useState<any[]>([]);

    // Form state
    const [formData, setFormData] = useState({
        name: '',
        phone: '',
        email: '',
        idNumber: '', // CCCD
    });

    const filteredGuests = guests.filter(g =>
        g.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (g.phone && g.phone.includes(searchQuery)) ||
        (g.email && g.email.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (g.idNumber && g.idNumber.toLowerCase().includes(searchQuery.toLowerCase()))
    );

    const handleAddGuest = async () => {
        if (!formData.name.trim() || !formData.phone.trim()) {
            toast.error('Vui lòng nhập Tên và Số điện thoại!');
            return;
        }

        try {
            await createGuest({
                name: formData.name.trim(),
                phone: formData.phone.trim(),
                email: formData.email.trim() || undefined,
                idNumber: formData.idNumber.trim() || undefined,
                propertyId: propertyId || ''
            });
            setIsAddModalOpen(false);
            setFormData({ name: '', phone: '', email: '', idNumber: '' });
        } catch (error) {
            console.error(error);
        }
    };

    const handleEditClick = (guest: any) => {
        setSelectedGuest(guest);
        setFormData({
            name: guest.name || '',
            phone: guest.phone || '',
            email: guest.email || '',
            idNumber: guest.idNumber || '',
        });
        setIsEditModalOpen(true);
    };

    const handleEditGuest = async () => {
        if (!selectedGuest) return;

        if (!formData.name.trim() || !formData.phone.trim()) {
            toast.error('Vui lòng nhập Tên và Số điện thoại!');
            return;
        }

        try {
            await updateGuest({
                id: selectedGuest.id,
                dto: {
                    name: formData.name.trim(),
                    phone: formData.phone.trim(),
                    email: formData.email.trim() || undefined,
                    idNumber: formData.idNumber.trim() || undefined,
                }
            });
            setIsEditModalOpen(false);
        } catch (error) {
            console.error(error);
        }
    };

    const handleViewHistory = async (guest: any) => {
        setSelectedGuest(guest);
        setGuestHistory(guest.bookings || []);
        setIsHistoryModalOpen(true);
    };

    const handleDeleteGuest = async (id: string) => {
        if (!confirm('Bạn có chắc chắn muốn xóa khách hàng này?')) return;
        try {
            await removeGuest(id);
        } catch (error) {
            console.error(error);
        }
    };

    return (
        <div className="flex-1 space-y-6 p-8 pt-6">
            <div className="flex items-center justify-between border-b border-gray-200 pb-5">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight text-gray-900">Khách hàng</h2>
                    <p className="text-muted-foreground mt-2 text-sm">
                        Hồ sơ CRM, lịch sử lưu trú, phân loại VIP và thẻ (tags) khách hàng.
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <Button
                        onClick={() => {
                            setFormData({ name: '', phone: '', email: '', idNumber: '' });
                            setIsAddModalOpen(true);
                        }}
                        className="bg-blue-600 hover:bg-blue-700 text-white"
                    >
                        <Plus className="mr-2 h-4 w-4" />
                        Thêm khách hàng
                    </Button>
                </div>
            </div>

            <div className="flex items-center space-x-3 mb-6">
                <div className="relative flex-1 max-w-md">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                    <Input
                        placeholder="Tìm kiếm tên, số điện thoại, CCCD, email..."
                        className="pl-9 bg-white border-gray-200 text-gray-700"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 flex flex-col justify-center">
                    <span className="text-gray-400 text-xs font-medium uppercase tracking-wider">Tổng số khách</span>
                    <span className="text-2xl font-bold text-gray-900 mt-1">{guests.length}</span>
                </div>
            </div>

            <div className="border border-gray-200 rounded-xl overflow-hidden bg-gray-50">
                <Table>
                    <TableHeader className="bg-gray-50/80 border-b border-gray-200">
                        <TableRow className="hover:bg-transparent border-gray-200">
                            <TableHead className="text-gray-500 font-medium py-4">Khách hàng</TableHead>
                            <TableHead className="text-gray-500 font-medium py-4">Liên hệ</TableHead>
                            <TableHead className="text-gray-500 font-medium py-4">CCCD/Passport</TableHead>
                            <TableHead className="text-gray-500 font-medium py-4 text-center">Số đơn đặt</TableHead>
                            <TableHead className="text-gray-500 font-medium py-4">Phân loại</TableHead>
                            <TableHead className="text-gray-500 font-medium py-4 text-right">Thao tác</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {filteredGuests.length > 0 ? filteredGuests.map((guest) => {
                            const bookingsCount = guest._count?.bookings || 0;
                            const isVip = bookingsCount >= 3;

                            return (
                                <TableRow key={guest.id} className="border-b border-gray-200/60 hover:bg-gray-100/40 cursor-pointer" onClick={() => handleViewHistory(guest)}>
                                    <TableCell>
                                        <div className="flex items-center gap-3">
                                            <div className="h-10 w-10 rounded-full bg-gray-100 border border-gray-300 flex items-center justify-center text-sm font-medium text-gray-600 uppercase">
                                                {guest.name.charAt(0)}
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="font-semibold text-gray-800">{guest.name}</span>
                                                    {isVip && <Star className="h-3.5 w-3.5 text-yellow-500 fill-yellow-500" />}
                                                </div>
                                                <span className="text-xs text-gray-400">{guest.id.substring(0, 10)}...</span>
                                            </div>
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-2 text-sm text-gray-600">
                                                <Phone className="h-3 w-3 text-gray-400" />
                                                {guest.phone || '-'}
                                            </div>
                                            {guest.email && (
                                                <div className="flex items-center gap-2 text-sm text-gray-500">
                                                    <Mail className="h-3 w-3 text-gray-400" />
                                                    {guest.email}
                                                </div>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell>
                                        <span className="text-sm text-gray-600 font-mono tracking-wider">{guest.idNumber || '-'}</span>
                                    </TableCell>
                                    <TableCell className="text-center text-gray-700 font-medium">{bookingsCount}</TableCell>
                                    <TableCell>
                                        {isVip ? (
                                            <Badge variant="outline" className="border-yellow-600/50 bg-yellow-500/10 text-yellow-500">Khách VIP</Badge>
                                        ) : (
                                            <Badge variant="outline" className="border-gray-300 bg-gray-100 text-gray-500">Khách thường</Badge>
                                        )}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <Button variant="ghost" className="h-8 w-8 p-0 text-gray-500 hover:text-blue-700 hover:bg-gray-100" onClick={(e) => e.stopPropagation()}>
                                                    <MoreHorizontal className="h-4 w-4" />
                                                </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end" className="bg-gray-50 border-gray-200 text-gray-700">
                                                <DropdownMenuItem className="hover:bg-gray-100 cursor-pointer" onClick={(e) => { e.stopPropagation(); handleViewHistory(guest); }}>
                                                    <History className="mr-2 h-4 w-4" /> Xem lịch sử
                                                </DropdownMenuItem>
                                                <DropdownMenuItem className="hover:bg-gray-100 cursor-pointer" onClick={(e) => { e.stopPropagation(); handleEditClick(guest); }}>
                                                    Chỉnh sửa hồ sơ
                                                </DropdownMenuItem>
                                                <DropdownMenuSeparator className="bg-gray-100" />
                                                <DropdownMenuItem className="text-red-400 hover:bg-red-500/10 cursor-pointer" onClick={(e) => { e.stopPropagation(); handleDeleteGuest(guest.id); }}>
                                                    Xóa khách hàng
                                                </DropdownMenuItem>
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </TableCell>
                                </TableRow>
                            );
                        }) : (
                            <TableRow>
                                <TableCell colSpan={6} className="h-32 text-center text-gray-400">
                                    Không có khách hàng nào.
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>

            {/* Add Guest Modal */}
            <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
                <DialogContent className="bg-white border-gray-200 text-gray-900 max-w-md">
                    <DialogHeader>
                        <DialogTitle>Thêm khách hàng mới</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Tên khách hàng *</label>
                            <Input
                                placeholder="VD: Nguyễn Văn A"
                                className="bg-gray-50 border-gray-200"
                                value={formData.name}
                                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Số CCCD / Passport</label>
                            <Input
                                placeholder="Nhập số CCCD"
                                className="bg-gray-50 border-gray-200 font-mono"
                                value={formData.idNumber}
                                onChange={(e) => setFormData({ ...formData, idNumber: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Số điện thoại *</label>
                            <Input
                                placeholder="VD: 0987654321"
                                className="bg-gray-50 border-gray-200"
                                value={formData.phone}
                                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Email</label>
                            <Input
                                placeholder="VD: email@example.com"
                                className="bg-gray-50 border-gray-200"
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" className="border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-blue-700" onClick={() => setIsAddModalOpen(false)}>Hủy</Button>
                        <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleAddGuest}>Lưu khách hàng</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Edit Guest Modal */}
            <Dialog open={isEditModalOpen} onOpenChange={setIsEditModalOpen}>
                <DialogContent className="bg-white border-gray-200 text-gray-900 max-w-md">
                    <DialogHeader>
                        <DialogTitle>Chỉnh sửa hồ sơ khách hàng</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Tên khách hàng *</label>
                            <Input
                                placeholder="VD: Nguyễn Văn A"
                                className="bg-gray-50 border-gray-200"
                                value={formData.name}
                                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Số CCCD / Passport</label>
                            <Input
                                placeholder="Nhập số CCCD"
                                className="bg-gray-50 border-gray-200 font-mono"
                                value={formData.idNumber}
                                onChange={(e) => setFormData({ ...formData, idNumber: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Số điện thoại *</label>
                            <Input
                                placeholder="VD: 0987654321"
                                className="bg-gray-50 border-gray-200"
                                value={formData.phone}
                                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-600">Email</label>
                            <Input
                                placeholder="VD: email@example.com"
                                className="bg-gray-50 border-gray-200"
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" className="border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-blue-700" onClick={() => setIsEditModalOpen(false)}>Hủy</Button>
                        <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleEditGuest}>Cập nhật lại</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* View History Modal */}
            <Dialog open={isHistoryModalOpen} onOpenChange={setIsHistoryModalOpen}>
                <DialogContent className="bg-white border-gray-200 text-gray-900 max-w-3xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <FileText className="w-5 h-5 text-blue-500" />
                            Lịch sử Đặt phòng: {selectedGuest?.name}
                        </DialogTitle>
                    </DialogHeader>

                    <div className="mt-4 max-h-[60vh] overflow-y-auto pr-2">
                        {guestHistory.length === 0 ? (
                            <div className="text-center py-8 text-gray-400">Khách hàng này chưa có đơn đặt phòng nào.</div>
                        ) : (
                            <div className="space-y-4">
                                {guestHistory.map((booking: any) => (
                                    <div key={booking.id} className="bg-gray-50 border border-gray-200 rounded-lg p-4 flex flex-col gap-3">
                                        <div className="flex justify-between items-start">
                                            <div>
                                                <h4 className="font-bold text-blue-400">{booking.bookingCode || booking.code}</h4>
                                                <p className="text-xs text-gray-400">Nguồn: <span className="uppercase">{booking.source}</span></p>
                                            </div>
                                            <div className="flex gap-2">
                                                <Badge variant="outline" style={(() => {
                                                    const s: Record<string, { bg: string; text: string; border: string }> = {
                                                        PENDING: { bg: '#F59E0B20', text: '#F59E0B', border: '#F59E0B40' },
                                                        CONFIRMED: { bg: '#8B5CF620', text: '#8B5CF6', border: '#8B5CF640' },
                                                        CHECKED_IN: { bg: '#10B98120', text: '#10B981', border: '#10B98140' },
                                                        CHECKED_OUT: { bg: '#6B728020', text: '#9CA3AF', border: '#4B5563' },
                                                        CANCELLED: { bg: '#EF444420', text: '#EF4444', border: '#EF444440' },
                                                        NO_SHOW: { bg: '#6B728020', text: '#9CA3AF', border: '#4B5563' },
                                                    };
                                                    const c = s[booking.status] || { bg: '#3F3F46', text: '#fff', border: '#52525B' };
                                                    return { backgroundColor: c.bg, color: c.text, borderColor: c.border };
                                                })()}>
                                                    {{ PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', CHECKED_IN: 'Đang lưu trú', CHECKED_OUT: 'Đã trả phòng', CANCELLED: 'Đã hủy', NO_SHOW: 'Không đến' }[booking.status as string] || booking.status}
                                                </Badge>
                                                <Badge variant="outline" className={
                                                    booking.paymentStatus === 'PAID' ? 'text-emerald-400 border-emerald-400/30' :
                                                    booking.paymentStatus === 'PARTIAL' ? 'text-amber-400 border-amber-400/30' :
                                                    'text-red-400 border-red-400/30'
                                                }>
                                                    {{ PAID: 'Đã thanh toán', PARTIAL: 'Lệch toán', UNPAID: 'Chưa thanh toán' }[booking.paymentStatus as string] || booking.paymentStatus}
                                                </Badge>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-4 text-sm mt-2">
                                            <div className="bg-white rounded p-2">
                                                <span className="block text-xs uppercase text-gray-400 mb-1">Thời gian</span>
                                                <div className="text-gray-600">
                                                    {format(new Date(booking.checkIn), "dd/MM/yyyy")} &rarr; {format(new Date(booking.checkOut), "dd/MM/yyyy")}
                                                </div>
                                            </div>
                                            <div className="bg-white rounded p-2 text-right">
                                                <span className="block text-xs uppercase text-gray-400 mb-1">Tổng tiền</span>
                                                <div className="text-orange-400 font-bold">
                                                    {booking.totalAmount?.toLocaleString('vi-VN')} VND
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
