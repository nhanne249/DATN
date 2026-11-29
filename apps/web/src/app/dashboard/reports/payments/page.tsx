'use client';

import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { DateRange } from 'react-day-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, Calendar as CalendarIcon, HandCoins, Building2, SmartphoneNfc, FileX2, Wallet } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useAuthStore } from '@/store/use-auth-store';
import { usePaymentsReport } from '@/features/bookings/hooks/use-reports';
import { downloadCsvReport } from '@/features/bookings/services/report.service';
import { Skeleton } from '@/components/ui/skeleton';
import { subDays, startOfMonth, endOfMonth, startOfYear, endOfYear, format } from 'date-fns';
import { useMemo } from 'react';
import { toast } from 'sonner';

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
        case 'lastMonth': {
            const last = subDays(startOfMonth(now), 1);
            start = startOfMonth(last);
            end = endOfMonth(last);
            break;
        }
        case 'thisYear': start = startOfYear(now); end = endOfYear(now); break;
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

export default function PaymentsReportPage() {
    const { activePropertyId: propertyId } = useAuthStore();
    const [period, setPeriod] = useState('thisMonth');
    const [customDateRange, setCustomDateRange] = useState<DateRange | undefined>();

    const { start, end } = useMemo(() => getDatesFromPeriod(period, customDateRange), [period, customDateRange]);

    const { data: reportData, isLoading } = usePaymentsReport(propertyId || '', start, end);

    const data = reportData?.data || [];
    // bank + cash + card + ewallet (MoMo / VNPay) + other = all completed payments of the range
    const kpi = { bank: 0, cash: 0, card: 0, ewallet: 0, other: 0, total: 0, debt: 0, ...reportData?.kpi };

    const handleExport = () => {
        downloadCsvReport(`bao-cao-thanh-toan-${start}-${end}.csv`, [
            {
                title: `Tổng quan Thanh toán (${start} đến ${end})`,
                headers: ['Phương thức / Chỉ tiêu', 'Số tiền (VND)'],
                rows: [
                    ['Chuyển khoản', kpi.bank ?? 0],
                    ['Tiền mặt', kpi.cash ?? 0],
                    ['Thẻ VISA/Master', kpi.card ?? 0],
                    ['Ví điện tử (MoMo, VNPay)', kpi.ewallet ?? 0],
                    ['Khác', kpi.other ?? 0],
                    ['Tổng đã thu', kpi.total ?? 0],
                    ['Công nợ (Chưa thu)', kpi.debt ?? 0],
                ],
            },
            {
                title: 'Chi tiết theo ngày',
                headers: ['Ngày', 'Chuyển khoản (VND)', 'Tiền mặt (VND)', 'Thẻ (VND)', 'Ví điện tử (VND)', 'Khác (VND)'],
                rows: data.map((row: any) => [
                    row.date || '',
                    row.bank ?? 0,
                    row.cash ?? 0,
                    row.card ?? 0,
                    row.ewallet ?? 0,
                    row.other ?? 0,
                ]),
            },
        ]);
        toast.success('Đã xuất báo cáo thanh toán (.csv)');
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        <HandCoins className="w-6 h-6 text-amber-500" />
                        Báo cáo Thanh toán
                    </h1>
                    <p className="text-gray-500 mt-1">Phân tích dòng tiền theo phương thức thanh toán.</p>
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
                            <SelectItem value="thisMonth">Tháng này</SelectItem>
                            <SelectItem value="lastMonth">Tháng trước</SelectItem>
                            <SelectItem value="thisYear">Năm nay</SelectItem>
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
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
                <Card className="bg-emerald-950/20 border-emerald-900/50 hover:bg-emerald-900/20 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-emerald-400 uppercase tracking-wider">Chuyển khoản</p>
                                <h3 className="text-2xl font-bold text-gray-900 mt-2">{formatVND(kpi.bank)}</h3>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center">
                                <Building2 className="w-5 h-5 text-emerald-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-blue-950/20 border-blue-900/50 hover:bg-blue-900/20 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-blue-400 uppercase tracking-wider">Tiền mặt</p>
                                <h3 className="text-2xl font-bold text-gray-900 mt-2">{formatVND(kpi.cash)}</h3>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center">
                                <HandCoins className="w-5 h-5 text-blue-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-purple-950/20 border-purple-900/50 hover:bg-purple-900/20 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-purple-400 uppercase tracking-wider">Thẻ VISA/Master</p>
                                <h3 className="text-2xl font-bold text-gray-900 mt-2">{formatVND(kpi.card)}</h3>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-purple-500/10 flex items-center justify-center">
                                <SmartphoneNfc className="w-5 h-5 text-purple-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-amber-950/20 border-amber-900/50 hover:bg-amber-900/20 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-amber-500 uppercase tracking-wider">Ví điện tử / Khác</p>
                                <h3 className="text-2xl font-bold text-gray-900 mt-2">{formatVND(kpi.ewallet + kpi.other)}</h3>
                                <p className="text-xs text-gray-500 mt-1">MoMo, VNPay: {formatVND(kpi.ewallet)} · Khác: {formatVND(kpi.other)}</p>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center">
                                <Wallet className="w-5 h-5 text-amber-500" />
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="bg-rose-950/20 border-rose-900/50 hover:bg-rose-900/20 transition-colors">
                    <CardContent className="p-6">
                        <div className="flex justify-between items-start">
                            <div>
                                <p className="text-sm font-medium text-rose-400 uppercase tracking-wider">Công nợ (Chưa thu)</p>
                                <h3 className="text-2xl font-bold text-rose-200 mt-2">{formatVND(kpi.debt)}</h3>
                            </div>
                            <div className="w-10 h-10 rounded-full bg-rose-500/10 flex items-center justify-center">
                                <FileX2 className="w-5 h-5 text-rose-400" />
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Card className="bg-white border-zinc-900 shadow-lg">
                <CardHeader className="border-b border-gray-200/50 pb-4">
                    <CardTitle className="text-lg font-semibold text-gray-900">Xu hướng Phương thức thanh toán (Tháng)</CardTitle>
                </CardHeader>
                <CardContent className="pt-6">
                    <div className="h-[400px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                                <defs>
                                    <linearGradient id="colorBank" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.8} />
                                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorCard" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#c084fc" stopOpacity={0.8} />
                                        <stop offset="95%" stopColor="#c084fc" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorCash" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8} />
                                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorWallet" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.8} />
                                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorOther" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#71717a" stopOpacity={0.8} />
                                        <stop offset="95%" stopColor="#71717a" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <XAxis dataKey="date" stroke="#52525b" fontSize={12} tickLine={false} axisLine={false} />
                                <YAxis stroke="#52525b" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => `${value / 1000000}M`} />
                                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                                <Tooltip
                                    contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', color: '#fff', borderRadius: '8px' }}
                                    formatter={(value: any, name: any) => [formatVND(value as number), name]}
                                />
                                <Area type="monotone" dataKey="bank" name="Chuyển khoản" stroke="#10b981" fillOpacity={1} fill="url(#colorBank)" stackId="1" />
                                <Area type="monotone" dataKey="card" name="Thẻ VISA/Master" stroke="#c084fc" fillOpacity={1} fill="url(#colorCard)" stackId="1" />
                                <Area type="monotone" dataKey="cash" name="Tiền mặt" stroke="#3b82f6" fillOpacity={1} fill="url(#colorCash)" stackId="1" />
                                <Area type="monotone" dataKey="ewallet" name="Ví điện tử (MoMo, VNPay)" stroke="#f59e0b" fillOpacity={1} fill="url(#colorWallet)" stackId="1" />
                                <Area type="monotone" dataKey="other" name="Khác" stroke="#71717a" fillOpacity={1} fill="url(#colorOther)" stackId="1" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
