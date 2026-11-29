'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';
import { format } from 'date-fns';
import { FileWarning, Search, Filter, Download, ArrowUpRight, Wallet, X } from 'lucide-react';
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

export default function ReceivablesPage() {
    const router = useRouter();
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
    const { data: receivablesRaw, isLoading: loading } = useQuery({
        queryKey: ['finance', 'receivables', propertyId],
        queryFn: async () => {
            const res = await axiosInstance.get('/finance/receivables', { params: { propertyId } });
            const data: unknown = res.data;
            return (Array.isArray(data) ? data : (data as { data?: unknown[] } | null)?.data || []) as any[];
        },
        enabled: !!propertyId,
    });
    const receivables = receivablesRaw ?? [];
    const [searchTerm, setSearchTerm] = useState('');
    const [sourceFilter, setSourceFilter] = useState('ALL');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [minDebt, setMinDebt] = useState('');

    const sourceOptions = useMemo(() => {
        const set = new Set<string>();
        receivables.forEach((r) => {
            set.add(r.source || 'Walk-in');
        });
        return Array.from(set).sort();
    }, [receivables]);

    const filteredData = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        const minDebtNum = minDebt ? toNumber(minDebt) : 0;
        return receivables.filter((r) => {
            const source = r.source || 'Walk-in';
            if (sourceFilter !== 'ALL' && source !== sourceFilter) return false;
            if (statusFilter !== 'ALL' && r.paymentStatus !== statusFilter) return false;
            const debtAmount = Math.max(0, toNumber(r.totalAmount) - toNumber(r.paidAmount));
            if (minDebtNum > 0 && debtAmount < minDebtNum) return false;
            if (!term) return true;
            return (
                r.code?.toLowerCase().includes(term) ||
                r.guest?.name?.toLowerCase().includes(term) ||
                r.source?.toLowerCase().includes(term) ||
                r.otaCode?.toLowerCase().includes(term)
            );
        });
    }, [receivables, searchTerm, sourceFilter, statusFilter, minDebt]);

    const activeFilterCount = [
        sourceFilter !== 'ALL',
        statusFilter !== 'ALL',
        Boolean(minDebt && toNumber(minDebt) > 0),
    ].filter(Boolean).length;

    const resetFilters = () => {
        setSourceFilter('ALL');
        setStatusFilter('ALL');
        setMinDebt('');
    };

    const getStatusLabel = (status: string) => {
        if (status === 'UNPAID') return 'Chưa thu';
        if (status === 'PARTIAL') return 'Thu 1 phần';
        return status || '';
    };

    const getStatusDisplay = (status: string) => {
        if (status === 'UNPAID') return <span className="text-orange-500 bg-orange-500/10 px-2 py-0.5 rounded text-xs font-medium border border-orange-500/20">Chưa thu</span>;
        if (status === 'PARTIAL') return <span className="text-blue-500 bg-blue-500/10 px-2 py-0.5 rounded text-xs font-medium border border-blue-500/20">Thu 1 phần</span>;
        return <span className="text-gray-500 bg-gray-100 px-2 py-0.5 rounded text-xs font-medium uppercase">{status}</span>;
    };

    const handleExport = () => {
        downloadCsvReport(`cong-no-${format(new Date(), 'yyyy-MM-dd')}.csv`, [
            {
                title: `Danh sách Công nợ (${filteredData.length})`,
                headers: [
                    'Mã đặt phòng',
                    'Nguồn',
                    'Tên khách hàng',
                    'Tổng tiền (VND)',
                    'Đã thu (VND)',
                    'Công nợ (VND)',
                    'Trạng thái',
                    'OTA code',
                    'Ghi chú',
                    'Ngày tạo',
                    'Người tạo',
                    'Hạn thanh toán (Check-out)',
                ],
                rows: filteredData.map((r) => {
                    const total = toNumber(r.totalAmount);
                    const paid = toNumber(r.paidAmount);
                    const debt = Math.max(0, total - paid);
                    return [
                        r.code || 'N/A',
                        r.source || 'Walk-in',
                        r.guest?.name || 'Walk-in',
                        total,
                        paid,
                        debt,
                        getStatusLabel(r.paymentStatus),
                        r.otaCode || '',
                        r.notes || '',
                        r.createdAt ? format(new Date(r.createdAt), 'dd/MM/yyyy') : '',
                        r.createdBy?.name || 'Hệ thống',
                        r.checkOut ? format(new Date(r.checkOut), 'dd/MM/yyyy') : '',
                    ];
                }),
            },
        ]);
        toast.success('Đã xuất danh sách công nợ (.csv)');
    };

    return (
        <div className="p-6 max-w-[1600px] mx-auto space-y-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold font-serif text-gray-900 flex items-center gap-2">
                        <FileWarning className="w-6 h-6 text-orange-500" /> Quản lý Công nợ
                    </h1>
                    <p className="text-gray-500 text-sm mt-1">Danh sách các khoản tiền chưa thanh toán từ khách hàng / đối tác</p>
                </div>
                <div className="flex gap-2 w-full md:w-auto">
                    <div className="relative flex-1 md:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <Input
                            placeholder="Tìm mã Booking, tên khách, OTA Code..."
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
                                        ? 'border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100'
                                        : 'border-gray-200 text-gray-600 hover:bg-gray-100'
                                }
                            >
                                <Filter className="w-4 h-4 mr-2" />
                                Lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-72 bg-white border-gray-200 text-gray-900 space-y-4" align="end">
                            <div className="flex items-center justify-between">
                                <h4 className="font-semibold text-sm">Lọc công nợ</h4>
                                {activeFilterCount > 0 && (
                                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-gray-500" onClick={resetFilters}>
                                        <X className="h-3 w-3 mr-1" /> Xóa lọc
                                    </Button>
                                )}
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs text-gray-500">Nguồn đặt phòng</Label>
                                <Select value={sourceFilter} onValueChange={setSourceFilter}>
                                    <SelectTrigger className="bg-gray-50 border-gray-200 h-9 text-xs">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="bg-white border-gray-200">
                                        <SelectItem value="ALL">Tất cả nguồn</SelectItem>
                                        {sourceOptions.map((src) => (
                                            <SelectItem key={src} value={src}>{src}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs text-gray-500">Trạng thái thanh toán</Label>
                                <Select value={statusFilter} onValueChange={setStatusFilter}>
                                    <SelectTrigger className="bg-gray-50 border-gray-200 h-9 text-xs">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="bg-white border-gray-200">
                                        <SelectItem value="ALL">Tất cả trạng thái</SelectItem>
                                        <SelectItem value="UNPAID">Chưa thu</SelectItem>
                                        <SelectItem value="PARTIAL">Thu 1 phần</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs text-gray-500">Công nợ tối thiểu (VND)</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    placeholder="VD: 500000"
                                    value={minDebt}
                                    onChange={(e) => setMinDebt(e.target.value)}
                                    className="bg-gray-50 border-gray-200 h-9 text-xs"
                                />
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
                                <th className="px-4 py-3 font-medium">Mã đặt phòng</th>
                                <th className="px-4 py-3 font-medium">Nguồn</th>
                                <th className="px-4 py-3 font-medium">Tên khách hàng</th>
                                <th className="px-4 py-3 font-medium text-right">Số tiền (Công nợ)</th>
                                <th className="px-4 py-3 font-medium">Trạng thái</th>
                                <th className="px-4 py-3 font-medium">OTA code</th>
                                <th className="px-4 py-3 font-medium">Ghi chú</th>
                                <th className="px-4 py-3 font-medium">Ngày tạo</th>
                                <th className="px-4 py-3 font-medium">Người tạo</th>
                                <th className="px-4 py-3 font-medium">Hạn thanh toán</th>
                                <th className="px-4 py-3 font-medium text-right">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/50 text-gray-600">
                            {loading ? (
                                <tr>
                                    <td colSpan={11} className="px-4 py-8 text-center text-gray-400">Đang tải dữ liệu công nợ...</td>
                                </tr>
                            ) : filteredData.length > 0 ? (
                                filteredData.map(r => {
                                    const debtAmount = Math.max(0, toNumber(r.totalAmount) - toNumber(r.paidAmount));
                                    return (
                                        <tr
                                            key={r.id}
                                            onClick={() => router.push(`/dashboard/bookings/${r.id}`)}
                                            className="hover:bg-gray-50/80 transition-colors group cursor-pointer"
                                        >
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-gray-900 flex items-center gap-1 group-hover:text-amber-500 transition-colors">
                                                    {r.code || 'N/A'}
                                                    <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100" />
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-xs uppercase text-gray-500 font-medium">{r.source || 'Walk-in'}</td>
                                            <td className="px-4 py-3 font-medium text-gray-700">{r.guest?.name || 'Walk-in'}</td>
                                            <td className="px-4 py-3 text-right font-bold text-orange-400">
                                                {debtAmount.toLocaleString('vi-VN')} ₫
                                            </td>
                                            <td className="px-4 py-3">
                                                {getStatusDisplay(r.paymentStatus)}
                                            </td>
                                            <td className="px-4 py-3 text-xs text-gray-500 font-mono">
                                                {r.otaCode || '-'}
                                            </td>
                                            <td className="px-4 py-3 text-xs max-w-[150px] truncate" title={r.notes}>
                                                {r.notes || '-'}
                                            </td>
                                            <td className="px-4 py-3 text-gray-500 text-xs">
                                                {r.createdAt ? format(new Date(r.createdAt), 'dd/MM/yyyy') : '—'}
                                            </td>
                                            <td className="px-4 py-3 text-xs">
                                                {r.createdBy?.name || 'Hệ thống'}
                                            </td>
                                            <td className="px-4 py-3 text-gray-500 text-xs">
                                                {r.checkOut ? format(new Date(r.checkOut), 'dd/MM/yyyy') : '—'}
                                            </td>
                                            <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-7 px-2.5 text-xs border-orange-200 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
                                                    onClick={() => router.push(`/dashboard/bookings/${r.id}`)}
                                                >
                                                    <Wallet className="w-3 h-3 mr-1" /> Thu tiền
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })
                            ) : (
                                <tr>
                                    <td colSpan={11} className="px-4 py-8 text-center text-gray-400">Không tìm thấy công nợ nào. Tuyệt vời!</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}
