'use client';

import React, { useState } from 'react';
import {
    Download, Calendar as CalendarIcon, Filter,
    TrendingUp, TrendingDown, DollarSign, Users,
    Activity, Building, Wallet, CreditCard,
    PieChart, BarChart3
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
    BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
    AreaChart, Area, ComposedChart
} from 'recharts';

import { Skeleton } from '@/components/ui/skeleton';
import { subDays, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear, subMonths, subQuarters, subYears, format } from 'date-fns';
import { useAuthStore } from '@/store/use-auth-store';
import { useMonthlyReport, useReportSummary } from '@/features/bookings/hooks/use-reports';
import { reportService } from '@/features/bookings/services/report.service';

interface ReportSummary {
    revenue: { totalRevenue: number; roomRevenue: number; serviceRevenue: number; totalCollected: number };
    payments: { bank: number; cash: number; card: number; ewallet: number; other: number; total: number; debt: number };
    operations: { avgOcc: number; totalCheckIn: number; totalCheckOut: number; cleanPercent: number };
    /** Room metrics of the range: room charges only, occupied / available room-nights */
    performance: { adr: number; revpar: number; occ: number; alos: number; roomNights: number; availableRoomNights: number; roomRevenue: number };
    /** Collected revenue − expenses of the range */
    profit: { expense: number; gross: number };
}

interface MonthlyRow {
    month: string;
    revenue: number;
    expense: number;
    occupancy: number;
    gross?: number;
    adr?: number;
    revpar?: number;
}

const EMPTY_SUMMARY: ReportSummary = {
    revenue: { totalRevenue: 0, roomRevenue: 0, serviceRevenue: 0, totalCollected: 0 },
    payments: { bank: 0, cash: 0, card: 0, ewallet: 0, other: 0, total: 0, debt: 0 },
    operations: { avgOcc: 0, totalCheckIn: 0, totalCheckOut: 0, cleanPercent: 0 },
    performance: { adr: 0, revpar: 0, occ: 0, alos: 0, roomNights: 0, availableRoomNights: 0, roomRevenue: 0 },
    profit: { expense: 0, gross: 0 },
};

// Declared at module scope so recharts doesn't remount it on every render.
const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
        return (
            <div className="bg-gray-50 border border-gray-200 p-3 rounded-lg shadow-xl text-sm">
                <p className="font-medium text-gray-800 mb-2">{label}</p>
                {payload.map((entry: any, index: number) => (
                    <div key={index} className="flex items-center gap-2 mb-1">
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                        <span className="text-gray-500">{entry.name}:</span>
                        <span className="font-semibold text-gray-800">
                            {entry.name.includes('%') || entry.name.includes('Lấp đầy')
                                ? `${entry.value}%`
                                : entry.name.includes('ADR') || entry.name.includes('RevPAR')
                                    ? `${entry.value}k`
                                    : `${entry.value}tr`}
                        </span>
                    </div>
                ))}
            </div>
        );
    }
    return null;
};

export default function ReportsPage() {
    const { activePropertyId: propertyId } = useAuthStore();
    const [dateRange, setDateRange] = useState('this_month');

    const getRangeForPeriod = (period: string) => {
        const today = new Date();

        switch (period) {
            case 'last_month': {
                const start = startOfMonth(subMonths(today, 1));
                const end = endOfMonth(subMonths(today, 1));
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
            case 'this_quarter': {
                const start = startOfQuarter(today);
                const end = endOfQuarter(today);
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
            case 'this_year': {
                const start = startOfYear(today);
                const end = endOfYear(today);
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
            default: {
                const start = startOfMonth(today);
                const end = endOfMonth(today);
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
        }
    };

    const getPreviousRangeForPeriod = (period: string) => {
        const today = new Date();

        switch (period) {
            case 'last_month': {
                const start = startOfMonth(subMonths(today, 2));
                const end = endOfMonth(subMonths(today, 2));
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
            case 'this_quarter': {
                const start = startOfQuarter(subQuarters(today, 1));
                const end = endOfQuarter(subQuarters(today, 1));
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
            case 'this_year': {
                const start = startOfYear(subYears(today, 1));
                const end = endOfYear(subYears(today, 1));
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
            default: {
                const start = startOfMonth(subMonths(today, 1));
                const end = endOfMonth(subMonths(today, 1));
                return { startDate: format(start, 'yyyy-MM-dd'), endDate: format(end, 'yyyy-MM-dd') };
            }
        }
    };

    const currentRange = getRangeForPeriod(dateRange);
    const previousRange = getPreviousRangeForPeriod(dateRange);
    const { data: summaryData, isLoading: isSummaryLoading } = useReportSummary(propertyId || '', currentRange.startDate, currentRange.endDate);
    const { data: previousSummaryData } = useReportSummary(propertyId || '', previousRange.startDate, previousRange.endDate);
    const { data: monthlyData, isLoading: isMonthlyLoading } = useMonthlyReport(propertyId || '', new Date().getFullYear().toString());

    const summary: ReportSummary = { ...EMPTY_SUMMARY, ...(summaryData as Partial<ReportSummary> | undefined) };
    const previousSummary: ReportSummary = { ...EMPTY_SUMMARY, ...(previousSummaryData as Partial<ReportSummary> | undefined) };

    const monthlyReportData: MonthlyRow[] = Array.isArray(monthlyData) ? monthlyData : [];

    // Charts: one point per month of the current year (revenue in millions, ADR / RevPAR in thousands)
    const toMillions = (value: number) => Math.round((value || 0) / 100000) / 10;
    const toThousands = (value: number) => Math.round((value || 0) / 1000);
    const mockFinancialData = monthlyReportData.map((item) => ({
        date: item.month,
        totalRev: toMillions(item.revenue),
        gross: toMillions(item.gross ?? (item.revenue || 0) - (item.expense || 0)),
    }));
    const mockOperationalData = monthlyReportData.map((item) => ({
        date: item.month,
        occ: item.occupancy || 0,
        adr: toThousands(item.adr ?? 0),
        revpar: toThousands(item.revpar ?? 0),
    }));

    // KPI cards: all figures for the selected range (server-side, same definitions as the detail reports)
    const finKpi = {
        totalRev: summary.revenue.totalRevenue,
        roomRev: summary.revenue.roomRevenue,
        servRev: summary.revenue.serviceRevenue,
        nights: summary.performance.roomNights,
        gross: summary.profit.gross,
    };
    const perfKpi = {
        adr: summary.performance.adr,
        revpar: summary.performance.revpar,
        occ: summary.performance.occ,
        alos: summary.performance.alos,
    };

    const formatVND = (value: number) => {
        return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);
    };

    const getDeltaLabel = (current: number, previous: number) => {
        if (!previous) return 'Chưa có dữ liệu so sánh';
        const delta = ((current - previous) / previous) * 100;
        return `${delta >= 0 ? 'Tăng' : 'Giảm'} ${Math.abs(Math.round(delta))}% so với kỳ trước`;
    };

    const handleExport = async () => {
        if (!propertyId) return;

        try {
            const response = await reportService.exportRevenueReport(propertyId, currentRange.startDate, currentRange.endDate);
            const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'revenue-report.csv';
            link.click();
            window.URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Failed to export revenue report', error);
        }
    };


    return (
        <div className="flex-1 space-y-6 p-8 pt-6">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-200 pb-5">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight text-gray-900">Báo cáo & Thống kê</h2>
                    <p className="text-muted-foreground mt-2 text-sm">
                        Phân tích thông minh các chỉ số tài chính và hoạt động kinh doanh (Business Intelligence).
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                        {getDeltaLabel(summary.revenue.totalRevenue, previousSummary.revenue.totalRevenue)}
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <Select value={dateRange} onValueChange={setDateRange}>
                        <SelectTrigger className="w-[180px] bg-white border-gray-200 text-gray-600">
                            <CalendarIcon className="w-4 h-4 mr-2" />
                            <SelectValue placeholder="Thời gian" />
                        </SelectTrigger>
                        <SelectContent className="bg-white border-gray-200">
                            <SelectItem value="this_month">Tháng này</SelectItem>
                            <SelectItem value="last_month">Tháng trước</SelectItem>
                            <SelectItem value="this_quarter">Quý này</SelectItem>
                            <SelectItem value="this_year">Năm nay</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleExport}>
                        <Download className="mr-2 h-4 w-4" />
                        Xuất báo cáo
                    </Button>
                </div>
            </div>

            <Tabs defaultValue="financial" className="space-y-6">
                <TabsList className="bg-gray-50 border border-gray-200 h-12 p-1">
                    <TabsTrigger value="financial" className="data-[state=active]:bg-gray-100 h-full px-6">
                        <Wallet className="w-4 h-4 mr-2" />
                        Báo cáo Tài chính
                    </TabsTrigger>
                    <TabsTrigger value="operational" className="data-[state=active]:bg-gray-100 h-full px-6">
                        <Activity className="w-4 h-4 mr-2" />
                        Báo cáo Hoạt động (KPIs)
                    </TabsTrigger>
                </TabsList>

                {/* TAB: BÁO CÁO TÀI CHÍNH */}
                <TabsContent value="financial" className="space-y-6">
                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <Card className="bg-gray-50 border-gray-200">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm border-gray-200 font-medium text-gray-500">Doanh thu</CardTitle>
                                <DollarSign className="h-4 w-4 text-emerald-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-emerald-500">{formatVND(finKpi.totalRev)}</div>
                                <p className="text-xs text-gray-400 mt-1">Nghiệp vụ phòng: {formatVND(finKpi.roomRev)}</p>
                            </CardContent>
                        </Card>
                        <Card className="bg-gray-50 border-gray-200">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-gray-500">Doanh thu dịch vụ</CardTitle>
                                <CreditCard className="h-4 w-4 text-blue-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-blue-500">{formatVND(finKpi.servRev)}</div>
                                <p className="text-xs text-gray-400 mt-1">Chiếm {Math.round((finKpi.servRev / (finKpi.totalRev || 1)) * 100)}% tổng thu</p>
                            </CardContent>
                        </Card>
                        <Card className="bg-gray-50 border-gray-200">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-gray-500">Số đêm phòng</CardTitle>
                                <TrendingUp className="h-4 w-4 text-rose-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-gray-900">{finKpi.nights} <span className="text-sm font-normal text-gray-400">đêm</span></div>
                                <p className="text-xs text-gray-400 mt-1">Phòng có khách trong kỳ đã chọn</p>
                            </CardContent>
                        </Card>
                        <Card className="relative overflow-hidden bg-gray-50 border-gray-300">
                            <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/10 to-purple-500/10" />
                            <CardHeader className="relative flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-indigo-600">Lợi nhuận gộp</CardTitle>
                                <PieChart className="h-4 w-4 text-indigo-400" />
                            </CardHeader>
                            <CardContent className="relative">
                                <div className="text-2xl font-bold text-gray-900">{formatVND(finKpi.gross)}</div>
                                <p className="text-xs text-indigo-600 mt-1">Doanh thu đã thu − chi phí trong kỳ ({formatVND(summary.profit.expense)})</p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Financial Chart */}
                    <Card className="bg-gray-50 border-gray-200">
                        <CardHeader>
                            <CardTitle className="text-lg text-gray-800 font-medium">Biểu đồ Phân tích Dòng tiền</CardTitle>
                            <CardDescription className="text-gray-400">So sánh doanh thu, chi phí và lợi nhuận theo các tháng gần nhất (Triệu VNĐ)</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <div className="h-[400px] w-full mt-4">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={mockFinancialData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                                                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                            </linearGradient>
                                            <linearGradient id="colorExpense" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3} />
                                                <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                                        <XAxis dataKey="date" stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                                        <YAxis stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                                        <Tooltip content={<CustomTooltip />} />
                                        <Legend wrapperStyle={{ paddingTop: '20px' }} />
                                        <Area type="monotone" dataKey="totalRev" name="Doanh thu" stroke="#10b981" fillOpacity={1} fill="url(#colorRevenue)" strokeWidth={2} />
                                        <Area type="monotone" dataKey="gross" name="Lợi nhuận gộp" stroke="#8b5cf6" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* TAB: BÁO CÁO HOẠT ĐỘNG (KPI) */}
                <TabsContent value="operational" className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <Card className="bg-gray-50 border-gray-200">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-gray-500">Công suất phòng</CardTitle>
                                <Building className="h-4 w-4 text-blue-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-gray-900">{perfKpi.occ}%</div>
                                <p className="text-xs text-gray-400 mt-1">Dựa trên số phòng khả dụng thực tế</p>
                            </CardContent>
                        </Card>
                        <Card className="bg-gray-50 border-gray-200">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-gray-500">Giá ADR (Trung bình)</CardTitle>
                                <BarChart3 className="h-4 w-4 text-orange-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-gray-900">{formatVND(perfKpi.adr)}</div>
                                <p className="text-xs text-gray-400 mt-1 flex items-center">
                                    Average Daily Rate
                                </p>
                            </CardContent>
                        </Card>
                        <Card className="bg-gray-50 border-gray-200">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-gray-500">RevPAR</CardTitle>
                                <TrendingUp className="h-4 w-4 text-emerald-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-emerald-500">{formatVND(perfKpi.revpar)}</div>
                                <p className="text-xs text-gray-400 mt-1 flex items-center">
                                    Revenue Per Available Room
                                </p>
                            </CardContent>
                        </Card>
                        <Card className="bg-gray-50 border-gray-200">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-gray-500">ALOS</CardTitle>
                                <Users className="h-4 w-4 text-violet-500" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold text-gray-900">{perfKpi.alos} <span className="text-sm font-normal text-gray-400">đêm</span></div>
                                <p className="text-xs text-gray-400 mt-1 text-nowrap">Thời gian lưu trú trung bình</p>
                            </CardContent>
                        </Card>
                    </div>

                    <Card className="bg-gray-50 border-gray-200">
                        <CardHeader>
                            <CardTitle className="text-lg text-gray-800 font-medium">Biểu đồ Hiệu suất Hoạt động (KPIs)</CardTitle>
                            <CardDescription className="text-gray-400">Mối tương quan giữa Tỷ lệ lấp đầy, Tiền phòng bình quân (ADR) và Doanh thu trên mỗi phòng (RevPAR)</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <div className="h-[400px] w-full mt-4">
                                <ResponsiveContainer width="100%" height="100%">
                                    <ComposedChart data={mockOperationalData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                                        <XAxis dataKey="date" stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                                        <YAxis yAxisId="left" stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                                        <YAxis yAxisId="right" orientation="right" stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
                                        <Tooltip content={<CustomTooltip />} />
                                        <Legend wrapperStyle={{ paddingTop: '20px' }} />

                                        <Bar yAxisId="right" dataKey="occ" name="Tỷ lệ lấp đầy (%)" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={40} opacity={0.6} />
                                        <Line yAxisId="left" type="monotone" dataKey="adr" name="ADR (Giá TB/Phòng)" stroke="#f59e0b" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                                        <Line yAxisId="left" type="monotone" dataKey="revpar" name="RevPAR (Giá trị doanh thu/phòng sẵn có)" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                                    </ComposedChart>
                                </ResponsiveContainer>
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>
        </div>
    );
}
