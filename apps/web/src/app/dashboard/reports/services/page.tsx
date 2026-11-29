'use client';

import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { DateRange } from 'react-day-picker';
import { format, subDays, startOfMonth, endOfMonth } from 'date-fns';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, Calendar as CalendarIcon, ConciergeBell, Coffee, Wine, Utensils } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList } from 'recharts';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/use-auth-store';
import { useServicesReport } from '@/features/bookings/hooks/use-reports';
import { downloadCsvReport } from '@/features/bookings/services/report.service';

// static data removed

const formatVND = (value: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);
};

const getDatesFromPeriod = (period: string, customRange?: DateRange) => {
    const now = new Date();
    let start = subDays(now, 7);
    let end = now;

    switch (period) {
        case '7days': start = subDays(now, 7); break;
        case '30days': start = subDays(now, 30); break;
        case 'thisMonth': start = startOfMonth(now); end = endOfMonth(now); break;
        case 'custom':
            if (customRange?.from && customRange?.to) {
                start = customRange.from;
                end = customRange.to;
            }
            break;
    }
    return {
        start: format(start, 'yyyy-MM-dd'),
        end: format(end, 'yyyy-MM-dd')
    };
};

export default function ServicesReportPage() {
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
    const [period, setPeriod] = useState('7days');
    const [customDateRange, setCustomDateRange] = useState<DateRange | undefined>();

    const { start, end } = useMemo(() => getDatesFromPeriod(period, customDateRange), [period, customDateRange]);
    const { data: reportData, isLoading } = useServicesReport(propertyId, start, end);

    const data = reportData?.data || [];
    const trendData = reportData?.trendData || [];
    const kpi = reportData?.kpi || { totalRev: 0, totalQty: 0, topRev: { name: 'N/A', revenue: 0 }, topCnt: { name: 'N/A', count: 0 } };

    const handleExport = () => {
        downloadCsvReport(`bao-cao-dich-vu-${start}-${end}.csv`, [
            {
                title: `Tổng quan Dịch vụ (${start} đến ${end})`,
                headers: ['Chỉ tiêu', 'Giá trị'],
                rows: [
                    ['Doanh thu dịch vụ (VND)', kpi.totalRev ?? 0],
                    ['Tổng số lượng sản phẩm', kpi.totalQty ?? 0],
                    ['Dịch vụ doanh thu cao nhất', `${kpi.topRev?.name || 'N/A'} (${kpi.topRev?.revenue ?? 0} VND)`],
                    ['Dịch vụ bán chạy nhất', `${kpi.topCnt?.name || 'N/A'} (${kpi.topCnt?.count ?? 0} lượt)`],
                ],
            },
            {
                title: 'Chi tiết Doanh thu theo Dịch vụ',
                headers: ['Tên dịch vụ', 'Số lượng', 'Doanh thu (VND)'],
                rows: data.map((row: any) => [row.name || '', row.quantity ?? 0, row.revenue ?? 0]),
            },
            {
                title: 'Xu hướng tiêu thụ Dịch vụ (7 ngày)',
                headers: ['Ngày', 'Doanh thu dịch vụ (VND)'],
                rows: trendData.map((row: any) => [row.time || '', row.services ?? 0]),
            },
        ]);
        toast.success('Đã xuất báo cáo dịch vụ (.csv)');
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        <ConciergeBell className="w-6 h-6 text-pink-500" />
                        Báo cáo Dịch vụ
                    </h1>
                    <p className="text-gray-500 mt-1">Sản phẩm bán chạy và xu hướng sử dụng Minibar, F&B.</p>
                </div>

                <div className="flex items-center gap-3 flex-wrap justify-end">
                    {period === 'custom' && (
                        <div className="flex items-center gap-2">
                            <DateRangePicker date={customDateRange} setDate={setCustomDateRange} />
                        </div>
                    )}
                    <Select value={period} onValueChange={setPeriod}>
                        <SelectTrigger className="w-[160px] bg-gray-50 border-gray-200 text-gray-700">
                            <CalendarIcon className="w-4 h-4 mr-2 text-gray-500" />
                            <SelectValue placeholder="Chọn thời gian" />
                        </SelectTrigger>
                        <SelectContent className="bg-gray-50 border-gray-200 text-gray-900">
                            <SelectItem value="7days">7 ngày qua</SelectItem>
                            <SelectItem value="30days">30 ngày qua</SelectItem>
                            <SelectItem value="thisMonth">Tháng này</SelectItem>
                            <SelectItem value="custom">Tùy chỉnh...</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button
                        variant="outline"
                        className="border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-600"
                        onClick={handleExport}
                        disabled={isLoading}
                    >
                        <Download className="w-4 h-4 mr-2" />
                        Xuất báo cáo
                    </Button>
                </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="bg-gray-50 border-gray-200/50 hover:bg-gray-50 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-gray-500 uppercase tracking-wider">DT Dịch Vụ</p>
                                <h3 className="text-3xl font-bold text-pink-400 mt-2">{formatVND(kpi.totalRev)}</h3>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-pink-500/10 flex items-center justify-center">
                                <ConciergeBell className="w-5 h-5 text-pink-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-gray-50 border-gray-200/50 hover:bg-gray-50 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-gray-500 uppercase tracking-wider">Tổng sản phẩm</p>
                                <h3 className="text-3xl font-bold text-gray-900 mt-2">{kpi.totalQty} <span className="text-lg font-normal text-gray-400">sp</span></h3>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-orange-500/10 flex items-center justify-center">
                                <Coffee className="w-5 h-5 text-orange-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-gray-50 border-gray-200/50 hover:bg-gray-50 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-gray-500 uppercase tracking-wider">Top T.Thu</p>
                                <h3 className="text-xl font-bold text-gray-900 mt-1 pt-1">{kpi.topRev.name}</h3>
                                <p className="text-xs text-gray-400 mt-1">{formatVND(kpi.topRev.revenue)}</p>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center">
                                <Utensils className="w-5 h-5 text-emerald-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-gray-50 border-gray-200/50 hover:bg-gray-50 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-gray-500 uppercase tracking-wider">Top Số lượng</p>
                                <h3 className="text-xl font-bold text-gray-900 mt-1 pt-1">{kpi.topCnt.name}</h3>
                                <p className="text-xs text-gray-400 mt-1">{kpi.topCnt.count} lượt khách mua</p>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center">
                                <Wine className="w-5 h-5 text-blue-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="bg-white border-zinc-900 shadow-lg">
                    <CardHeader className="border-b border-gray-200/50 pb-4">
                        <CardTitle className="text-lg font-semibold text-gray-900">Top Dịch vụ (Theo Doanh thu)</CardTitle>
                    </CardHeader>
                    <CardContent className="pt-6">
                        <div className="h-[350px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={data} layout="vertical" margin={{ top: 10, right: 30, left: 40, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false} />
                                    <XAxis type="number" stroke="#52525b" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `${v / 1000000}M`} />
                                    <YAxis type="category" dataKey="name" stroke="#a1a1aa" fontSize={13} tickLine={false} axisLine={false} />
                                    <Tooltip
                                        cursor={{ fill: '#27272a' }}
                                        contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', color: '#fff', borderRadius: '8px' }}
                                        formatter={(value: any) => [formatVND(value as number), 'Doanh thu']}
                                    />
                                    <Bar dataKey="revenue" fill="#ec4899" radius={[0, 4, 4, 0]} barSize={24}>
                                        <LabelList dataKey="revenue" position="right" formatter={(v: any) => `${(v as number) / 1000000}M`} fill="#a1a1aa" fontSize={11} />
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-white border-zinc-900 shadow-lg">
                    <CardHeader className="border-b border-gray-200/50 pb-4">
                        <CardTitle className="text-lg font-semibold text-gray-900">Xu hướng tiêu thụ Dịch vụ (7 ngày)</CardTitle>
                    </CardHeader>
                    <CardContent className="pt-6">
                        <div className="h-[350px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={trendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                                    <XAxis dataKey="time" stroke="#52525b" fontSize={12} tickLine={false} axisLine={false} />
                                    <YAxis stroke="#52525b" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `${v / 1000000}M`} />
                                    <Tooltip
                                        cursor={{ fill: '#27272a' }}
                                        contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', color: '#fff', borderRadius: '8px' }}
                                        formatter={(value: any) => [formatVND(value as number), 'Doanh thu']}
                                    />
                                    <Bar dataKey="services" fill="#8b5cf6" radius={[4, 4, 0, 0]} barSize={32} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
