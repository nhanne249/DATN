'use client';

import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, CalendarDays, LineChart as LineChartIcon } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';

// static data removed

import { useAuthStore } from '@/store/use-auth-store';
import { useMonthlyReport } from '@/features/bookings/hooks/use-reports';
import { downloadCsvReport } from '@/features/bookings/services/report.service';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';

const formatVND = (value: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);
};

/** One month of GET /reports/monthly (collected revenue, room charges for ADR / RevPAR). */
interface MonthlyRow {
    month: string; // 'MM/yyyy'
    revenue: number;
    roomRevenue: number;
    serviceRevenue: number;
    expense: number;
    gross: number;
    roomNights: number;
    availableRoomNights: number;
    occupancy: number;
}

const asRows = (value: unknown): MonthlyRow[] => (Array.isArray(value) ? (value as MonthlyRow[]) : []);
const sum = (rows: MonthlyRow[], pick: (row: MonthlyRow) => number) =>
    rows.reduce((acc, row) => acc + (pick(row) || 0), 0);

export default function MonthlyReportPage() {
    const { activePropertyId: propertyId } = useAuthStore();
    const currentYear = new Date().getFullYear();
    const [year, setYear] = useState(currentYear.toString());
    const previousYear = (parseInt(year) - 1).toString();

    const { data: reportData, isLoading } = useMonthlyReport(propertyId || '', year);
    const { data: previousData } = useMonthlyReport(propertyId || '', previousYear);

    const yearData = asRows(reportData);
    const previousYearData = asRows(previousData);
    // Chart: revenue of each month, this year vs the year before
    const data = Array.from({ length: 12 }, (_, index) => ({
        month: `Th ${index + 1}`,
        [year]: yearData[index]?.revenue ?? 0,
        [previousYear]: previousYearData[index]?.revenue ?? 0,
    }));
    const yearOccupancy = (() => {
        const available = sum(yearData, (m) => m.availableRoomNights);
        return available > 0 ? Math.round((sum(yearData, (m) => m.roomNights) / available) * 100) : 0;
    })();
    const yearOptions = [currentYear, currentYear - 1, currentYear - 2].map(String);

    const handleExport = () => {
        const totalRev = sum(yearData, (m) => m.revenue);
        const totalRoomRev = sum(yearData, (m) => m.roomRevenue);
        const totalServiceRev = sum(yearData, (m) => m.serviceRevenue);
        const totalExpense = sum(yearData, (m) => m.expense);
        const totalGross = sum(yearData, (m) => m.gross);
        const totalNights = sum(yearData, (m) => m.roomNights);
        const totalAvailNights = sum(yearData, (m) => m.availableRoomNights);
        const totalPrevRev = sum(previousYearData, (m) => m.revenue);

        downloadCsvReport(`bao-cao-tong-hop-thang-${year}.csv`, [
            {
                title: `Tổng quan KQKD Năm ${year}`,
                headers: ['Chỉ tiêu', 'Giá trị'],
                rows: [
                    ['Tổng Doanh Thu (VND)', totalRev],
                    ['Tiền phòng (VND)', totalRoomRev],
                    ['Dịch vụ (VND)', totalServiceRev],
                    ['Chi phí (VND)', totalExpense],
                    ['Lợi nhuận gộp (VND)', totalGross],
                    ['Tổng số đêm phòng', totalNights],
                    ['Công suất trung bình (%)', yearOccupancy],
                ],
            },
            {
                title: `Chi tiết theo tháng (${year} vs ${previousYear})`,
                headers: [
                    'Tháng',
                    'Tổng Doanh Thu (VND)',
                    'Tiền phòng (VND)',
                    'Dịch vụ (VND)',
                    'Chi phí (VND)',
                    'Lợi nhuận gộp (VND)',
                    'Số đêm phòng',
                    'Đêm phòng khả dụng',
                    'OCC (%)',
                    `Doanh thu ${previousYear} (VND)`,
                ],
                rows: [
                    ...Array.from({ length: 12 }, (_, idx) => {
                        const m = yearData[idx];
                        const prev = previousYearData[idx];
                        return [
                            m?.month || `${String(idx + 1).padStart(2, '0')}/${year}`,
                            m?.revenue ?? 0,
                            m?.roomRevenue ?? 0,
                            m?.serviceRevenue ?? 0,
                            m?.expense ?? 0,
                            m?.gross ?? 0,
                            m?.roomNights ?? 0,
                            m?.availableRoomNights ?? 0,
                            m?.occupancy ?? 0,
                            prev?.revenue ?? 0,
                        ];
                    }),
                    [
                        'TỔNG / TB',
                        totalRev,
                        totalRoomRev,
                        totalServiceRev,
                        totalExpense,
                        totalGross,
                        totalNights,
                        totalAvailNights,
                        yearOccupancy,
                        totalPrevRev,
                    ],
                ],
            },
        ]);
        toast.success(`Đã xuất báo cáo tổng hợp năm ${year} (.csv)`);
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        <CalendarDays className="w-6 h-6 text-teal-500" />
                        Báo cáo Tổng hợp Tháng
                    </h1>
                    <p className="text-gray-500 mt-1">So sánh tổng quan kinh doanh giữa các năm theo lũy kế tháng.</p>
                </div>

                <div className="flex items-center gap-3">
                    <Select value={year} onValueChange={setYear}>
                        <SelectTrigger className="w-[120px] bg-gray-50 border-gray-200 text-gray-700">
                            <SelectValue placeholder="Năm" />
                        </SelectTrigger>
                        <SelectContent className="bg-gray-50 border-gray-200 text-gray-900">
                            {yearOptions.map((option) => (
                                <SelectItem key={option} value={option}>{option}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button
                        variant="outline"
                        className="border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-600"
                        onClick={handleExport}
                        disabled={isLoading}
                    >
                        <Download className="w-4 h-4 mr-2" />
                        Xuất Excel (Toàn bộ)
                    </Button>
                </div>
            </div>

            <Card className="bg-white border-zinc-900 shadow-lg mb-6">
                <CardHeader className="border-b border-gray-200/50 pb-4">
                    <CardTitle className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                        <LineChartIcon className="w-5 h-5 text-gray-500" />
                        Biến động Doanh Thu ({previousYear} vs {year})
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-6">
                    <div className="h-[400px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={data} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                                <XAxis dataKey="month" stroke="#52525b" fontSize={12} tickLine={false} axisLine={false} />
                                <YAxis stroke="#52525b" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `${v / 1000000}M`} />
                                <Tooltip
                                    contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', color: '#fff', borderRadius: '8px' }}
                                    formatter={(value: any) => value > 0 ? formatVND(value as number) : ['Chưa có', '']}
                                />
                                <Legend wrapperStyle={{ paddingTop: '20px' }} />
                                <Line type="monotone" dataKey={previousYear} name={`Năm ${previousYear}`} stroke="#52525b" strokeWidth={3} strokeDasharray="5 5" dot={false} />
                                <Line type="monotone" dataKey={year} name={`Năm ${year}`} stroke="#10b981" strokeWidth={4} activeDot={{ r: 8 }} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </CardContent>
            </Card>

            {/* Data Table */}
            <Card className="bg-white border-zinc-900 shadow-lg">
                <CardHeader className="border-b border-gray-200/50 pb-4">
                    <CardTitle className="text-lg font-semibold text-gray-900">Bảng thống kê Chi tiết KQKD {year}</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                    <div className="overflow-x-auto rounded-b-lg">
                        <table className="w-full text-left text-sm whitespace-nowrap">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="px-6 py-4 font-semibold text-gray-600 w-48 border-r border-gray-200">CÁC CHỈ TIÊU</th>
                                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(m => (
                                        <th key={m} className="px-4 py-4 font-semibold text-gray-600 text-right">Tháng {m}</th>
                                    ))}
                                    <th className="px-6 py-4 font-bold text-gray-900 text-right bg-gray-100/50">TỔNG/TB</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-800 text-gray-500">
                                <tr className="hover:bg-gray-50/30">
                                    <td className="px-6 py-4 font-medium text-gray-900 border-r border-gray-200">1. Tổng Doanh Thu</td>
                                    {yearData.map((m) => <td key={m.month} className="px-4 py-4 text-right">{m.revenue > 0 ? formatVND(m.revenue) : '-'}</td>)}
                                    <td className="px-6 py-4 font-bold text-gray-900 text-right bg-gray-100/50">{formatVND(sum(yearData, (m) => m.revenue))}</td>
                                </tr>
                                <tr className="hover:bg-gray-50/30 text-xs">
                                    <td className="px-6 py-2 pl-12 border-r border-gray-200">• Tiền phòng</td>
                                    {yearData.map((m) => <td key={m.month} className="px-4 py-2 text-right">{m.roomRevenue > 0 ? formatVND(m.roomRevenue) : '-'}</td>)}
                                    <td className="px-6 py-2 text-right bg-gray-100/50">{formatVND(sum(yearData, (m) => m.roomRevenue))}</td>
                                </tr>
                                <tr className="hover:bg-gray-50/30 text-xs text-gray-500 border-b border-gray-200">
                                    <td className="px-6 py-2 pl-12 border-r border-gray-200 pb-4">• Dịch vụ</td>
                                    {yearData.map((m) => <td key={m.month} className="px-4 py-2 text-right pb-4">{m.serviceRevenue > 0 ? formatVND(m.serviceRevenue) : '-'}</td>)}
                                    <td className="px-6 py-2 text-right bg-gray-100/50 pb-4">{formatVND(sum(yearData, (m) => m.serviceRevenue))}</td>
                                </tr>

                                <tr className="hover:bg-gray-50/30">
                                    <td className="px-6 py-4 font-medium text-gray-900 border-r border-gray-200">2. Số Đêm Phòng</td>
                                    {yearData.map((m) => <td key={m.month} className="px-4 py-4 text-right">{m.roomNights > 0 ? m.roomNights : '-'}</td>)}
                                    <td className="px-6 py-4 font-bold text-gray-900 text-right bg-gray-100/50">{sum(yearData, (m) => m.roomNights)}</td>
                                </tr>

                                <tr className="hover:bg-gray-50/30">
                                    <td className="px-6 py-4 font-medium text-gray-900 border-r border-gray-200">3. OCC (%)</td>
                                    {yearData.map((m) => <td key={m.month} className="px-4 py-4 text-right text-emerald-400">{m.occupancy > 0 ? m.occupancy + '%' : '-'}</td>)}
                                    <td className="px-6 py-4 font-bold text-emerald-400 text-right bg-gray-100/50">
                                        {yearOccupancy > 0 ? `${yearOccupancy}%` : '-'}
                                    </td>
                                </tr>

                                <tr className="hover:bg-gray-50/30">
                                    <td className="px-6 py-4 font-medium text-gray-900 border-r border-gray-200">4. Lợi nhuận gộp (Doanh thu − Chi phí)</td>
                                    {yearData.map((m) => <td key={m.month} className={`px-4 py-4 text-right ${m.gross < 0 ? 'text-rose-500' : ''}`}>{m.gross !== 0 ? formatVND(m.gross) : '-'}</td>)}
                                    <td className="px-6 py-4 font-bold text-amber-500 text-right bg-gray-100/50">{formatVND(sum(yearData, (m) => m.gross))}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
