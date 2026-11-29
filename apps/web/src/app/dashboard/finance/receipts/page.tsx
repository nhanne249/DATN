'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';
import { format } from 'date-fns';
import { CreditCard, Search, Filter, Download, ArrowUpRight, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import axiosInstance from '@/lib/axios';
import { useAuthStore } from '@/store/use-auth-store';
import { downloadCsvReport } from '@/features/bookings/services/report.service';
import { toNumber } from '@/lib/format';

type NormalizedMethod = 'CASH' | 'TRANSFER' | 'CREDIT_CARD' | 'MOMO' | 'VN_PAY' | 'OTHER';

const normalizeMethod = (method?: string | null): NormalizedMethod => {
    const mm = (method || '').toLowerCase();
    if (mm === 'cash') return 'CASH';
    if (mm === 'transfer' || mm === 'bank_transfer' || mm === 'bank') return 'TRANSFER';
    if (mm === 'card' || mm === 'credit_card' || mm === 'debit_card') return 'CREDIT_CARD';
    if (mm === 'momo') return 'MOMO';
    if (mm === 'vn_pay' || mm === 'vnpay') return 'VN_PAY';
    return 'OTHER';
};

const getMethodLabel = (method?: string | null): string => {
    const normalized = normalizeMethod(method);
    switch (normalized) {
        case 'CASH': return 'Tiền mặt';
        case 'TRANSFER': return 'Chuyển khoản';
        case 'CREDIT_CARD': return 'Thẻ tín dụng';
        case 'MOMO': return 'MoMo';
        case 'VN_PAY': return 'VNPAY';
        default: return method ? String(method) : 'Khác';
    }
};

export default function ReceiptsPage() {
    const router = useRouter();
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
    const { data: paymentsRaw, isLoading: loading } = useQuery({
        queryKey: ['finance', 'payments', propertyId],
        queryFn: async () => {
            const res = await axiosInstance.get('/finance/payments', { params: { propertyId } });
            const data: unknown = res.data;
            return (Array.isArray(data) ? data : (data as { data?: unknown[] } | null)?.data || []) as any[];
        },
        enabled: !!propertyId,
    });
    const payments = paymentsRaw ?? [];
    const [searchTerm, setSearchTerm] = useState('');
    const [methodFilter, setMethodFilter] = useState('ALL');

    const filteredPayments = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        return payments.filter((p) => {
            if (methodFilter !== 'ALL' && normalizeMethod(p.method) !== methodFilter) {
                return false;
            }
            if (!term) return true;
            return (
                p.booking?.code?.toLowerCase().includes(term) ||
                p.booking?.guest?.name?.toLowerCase().includes(term) ||
                (p.note || p.notes || '').toLowerCase().includes(term) ||
                getMethodLabel(p.method).toLowerCase().includes(term)
            );
        });
    }, [payments, searchTerm, methodFilter]);

    const getRoomsString = (bookingRooms: any[]) => {
        if (!bookingRooms || bookingRooms.length === 0) return 'Chưa gán';
        return bookingRooms.map(br => br.room?.roomNumber || 'Trống').join(', ');
    };

    const getMethodDisplay = (method?: string | null) => {
        const normalized = normalizeMethod(method);
        switch (normalized) {
            case 'CASH':
                return <span className="text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded text-xs font-medium">Tiền mặt</span>;
            case 'TRANSFER':
                return <span className="text-blue-600 bg-blue-500/10 px-2 py-0.5 rounded text-xs font-medium">Chuyển khoản</span>;
            case 'CREDIT_CARD':
                return <span className="text-violet-600 bg-violet-500/10 px-2 py-0.5 rounded text-xs font-medium">Thẻ tín dụng</span>;
            case 'MOMO':
                return <span className="text-pink-600 bg-pink-500/10 px-2 py-0.5 rounded text-xs font-medium">MoMo</span>;
            case 'VN_PAY':
                return <span className="text-sky-600 bg-sky-500/10 px-2 py-0.5 rounded text-xs font-medium">VNPAY</span>;
            default:
                return <span className="text-gray-500 bg-gray-100 px-2 py-0.5 rounded text-xs font-medium uppercase">{method || 'Khác'}</span>;
        }
    };

    const handleExport = () => {
        downloadCsvReport(`phieu-thu-${format(new Date(), 'yyyy-MM-dd')}.csv`, [
            {
                title: `Danh sách Phiếu thu (${filteredPayments.length})`,
                headers: ['Mã Booking', 'Phòng', 'Khách hàng', 'Số tiền (VND)', 'Phương thức', 'Ngày thanh toán', 'Nhân viên', 'Ghi chú'],
                rows: filteredPayments.map((payment) => {
                    const paidDate = payment.paidAt || payment.createdAt;
                    return [
                        payment.booking?.code || 'N/A',
                        getRoomsString(payment.booking?.bookingRooms),
                        payment.booking?.guest?.name || 'Walk-in',
                        toNumber(payment.amount),
                        getMethodLabel(payment.method),
                        paidDate ? format(new Date(paidDate), 'dd/MM/yyyy HH:mm') : '',
                        payment.staff?.name || 'Hệ thống',
                        payment.note || payment.notes || '',
                    ];
                }),
            },
        ]);
        toast.success('Đã xuất danh sách phiếu thu (.csv)');
    };

    const activeFilterCount = methodFilter !== 'ALL' ? 1 : 0;

    return (
        <div className="p-6 max-w-[1600px] mx-auto space-y-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold font-serif text-gray-900 flex items-center gap-2">
                        <CreditCard className="w-6 h-6 text-emerald-500" /> Danh sách Phiếu Thu
                    </h1>
                    <p className="text-gray-500 text-sm mt-1">Danh sách những lần nhận tiền vào (tiền cọc, thanh toán)</p>
                </div>
                <div className="flex gap-2 w-full md:w-auto">
                    <div className="relative flex-1 md:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <Input
                            placeholder="Tìm mã Booking, tên khách..."
                            className="pl-9 bg-white border-gray-200 text-gray-900 w-full"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                variant="outline"
                                className={
                                    activeFilterCount > 0
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                        : 'border-gray-200 text-gray-600 hover:bg-gray-100'
                                }
                            >
                                <Filter className="w-4 h-4 mr-2" />
                                Lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64 bg-white border-gray-200 text-gray-900 space-y-3" align="end">
                            <div className="flex items-center justify-between">
                                <h4 className="font-semibold text-sm">Lọc phiếu thu</h4>
                                {activeFilterCount > 0 && (
                                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-gray-500" onClick={() => setMethodFilter('ALL')}>
                                        <X className="h-3 w-3 mr-1" /> Xóa lọc
                                    </Button>
                                )}
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs text-gray-500">Phương thức thanh toán</Label>
                                <Select value={methodFilter} onValueChange={setMethodFilter}>
                                    <SelectTrigger className="bg-gray-50 border-gray-200 h-9 text-xs">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="bg-white border-gray-200">
                                        <SelectItem value="ALL">Tất cả phương thức</SelectItem>
                                        <SelectItem value="CASH">Tiền mặt</SelectItem>
                                        <SelectItem value="TRANSFER">Chuyển khoản</SelectItem>
                                        <SelectItem value="CREDIT_CARD">Thẻ tín dụng</SelectItem>
                                        <SelectItem value="MOMO">MoMo</SelectItem>
                                        <SelectItem value="VN_PAY">VNPAY</SelectItem>
                                        <SelectItem value="OTHER">Khác</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </PopoverContent>
                    </Popover>
                    <Button variant="outline" className="border-gray-200 text-gray-600 hover:bg-gray-100" onClick={handleExport}>
                        <Download className="w-4 h-4 mr-2" /> Xuất Excel
                    </Button>
                </div>
            </div>

            <Card className="bg-white border-gray-200 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                            <tr>
                                <th className="px-4 py-3 font-medium">Mã Booking</th>
                                <th className="px-4 py-3 font-medium">Phòng</th>
                                <th className="px-4 py-3 font-medium">Khách hàng</th>
                                <th className="px-4 py-3 font-medium text-right">Số tiền (VND)</th>
                                <th className="px-4 py-3 font-medium text-right">Quy đổi</th>
                                <th className="px-4 py-3 font-medium">Phương thức</th>
                                <th className="px-4 py-3 font-medium">Ngày thanh toán</th>
                                <th className="px-4 py-3 font-medium">Nhân viên</th>
                                <th className="px-4 py-3 font-medium">Ghi chú</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/50 text-gray-600">
                            {loading ? (
                                <tr>
                                    <td colSpan={9} className="px-4 py-8 text-center text-gray-400">Đang tải biểu dữ liệu phiếu thu...</td>
                                </tr>
                            ) : filteredPayments.length > 0 ? (
                                filteredPayments.map(payment => {
                                    const targetBookingId = payment.bookingId || payment.booking?.id;
                                    const paidDate = payment.paidAt || payment.createdAt;
                                    const noteText = payment.note || payment.notes;
                                    return (
                                        <tr
                                            key={payment.id}
                                            onClick={() => targetBookingId && router.push(`/dashboard/bookings/${targetBookingId}`)}
                                            className={targetBookingId ? 'hover:bg-gray-50/80 transition-colors group cursor-pointer' : 'hover:bg-gray-50/30 transition-colors group'}
                                        >
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-gray-900 flex items-center gap-1 group-hover:text-emerald-600 transition-colors">
                                                    {payment.booking?.code || 'N/A'}
                                                    {targetBookingId && <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100" />}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">{getRoomsString(payment.booking?.bookingRooms)}</td>
                                            <td className="px-4 py-3">{payment.booking?.guest?.name || 'Walk-in'}</td>
                                            <td className="px-4 py-3 text-right font-semibold text-emerald-500">
                                                {toNumber(payment.amount).toLocaleString('vi-VN')}
                                            </td>
                                            <td className="px-4 py-3 text-right text-gray-400">
                                                {toNumber(payment.amount).toLocaleString('vi-VN')}
                                            </td>
                                            <td className="px-4 py-3">
                                                {getMethodDisplay(payment.method)}
                                            </td>
                                            <td className="px-4 py-3 text-gray-500 text-xs">
                                                {paidDate ? format(new Date(paidDate), 'dd/MM/yyyy HH:mm') : '—'}
                                            </td>
                                            <td className="px-4 py-3 text-xs">
                                                {payment.staff?.name || 'Hệ thống'}
                                            </td>
                                            <td className="px-4 py-3 text-xs max-w-[200px] truncate" title={noteText}>
                                                {noteText || '-'}
                                            </td>
                                        </tr>
                                    );
                                })
                            ) : (
                                <tr>
                                    <td colSpan={9} className="px-4 py-8 text-center text-gray-400">Không tìm thấy giao dịch nào phù hợp.</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}
