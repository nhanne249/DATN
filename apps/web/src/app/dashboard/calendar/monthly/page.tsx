'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuthStore } from '@/store/use-auth-store';
import { useMonthlyCalendar, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { downloadCsv } from '@/features/portal/utils/download';

const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function MonthlyCalendarPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const [selectedPeriod, setSelectedPeriod] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });

  const { data, isLoading } = useMonthlyCalendar(
    propertyId,
    selectedPeriod.year,
    selectedPeriod.month,
  );
  const { exportMonthlyCalendar } = usePortalMutation(propertyId);

  const cells = useMemo(() => data?.days || [], [data?.days]);
  const year = data?.year ?? selectedPeriod.year;
  const month = data?.month ?? selectedPeriod.month;
  // Empty cells before day 1 so it lands under its weekday (the header starts on Monday)
  const leadingBlanks = (new Date(year, month - 1, 1).getDay() + 6) % 7;

  const shiftMonth = (delta: number) => {
    setSelectedPeriod((prev) => {
      const shifted = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: shifted.getFullYear(), month: shifted.getMonth() + 1 };
    });
  };

  const handleMonthInputChange = (value: string) => {
    const match = /^(\d{4})-(\d{2})$/.exec(value);
    if (!match) return;
    const nextYear = Number(match[1]);
    const nextMonth = Number(match[2]);
    if (nextYear >= 2000 && nextYear <= 2100 && nextMonth >= 1 && nextMonth <= 12) {
      setSelectedPeriod({ year: nextYear, month: nextMonth });
    }
  };

  const handleExportCsv = async () => {
    const res = await exportMonthlyCalendar.mutateAsync({
      propertyId,
      year: selectedPeriod.year,
      month: selectedPeriod.month,
    });
    const payload = res?.data;
    const exportDays = payload?.days ?? cells;
    const exportYear = payload?.year ?? selectedPeriod.year;
    const exportMonth = String(payload?.month ?? selectedPeriod.month).padStart(2, '0');

    downloadCsv(
      `occupancy-${exportYear}-${exportMonth}.csv`,
      ['Ngày', 'Ngày trong tháng', 'Phòng đang ở', 'Tổng phòng', 'Phòng trống', 'Check-in', 'Check-out', 'Công suất (%)'],
      exportDays.map((cell: any) => [
        String(cell.date).slice(0, 10),
        cell.day,
        cell.occupied,
        cell.total,
        Math.max(0, Number(cell.total) - Number(cell.occupied)),
        cell.checkIn,
        cell.checkOut,
        cell.occupancyRate,
      ]),
    );
  };

  const monthInputValue = `${selectedPeriod.year}-${String(selectedPeriod.month).padStart(2, '0')}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Lịch tháng</h1>
          <p className="mt-1 text-sm text-gray-500">
            Theo dõi công suất theo từng ngày để chốt chính sách giá và hạn mức phòng.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-gray-300 bg-white px-1 py-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-gray-600 hover:bg-gray-100"
              aria-label="Tháng trước"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <input
              type="month"
              aria-label="Chọn tháng"
              value={monthInputValue}
              onChange={(e) => handleMonthInputChange(e.target.value)}
              className="h-8 bg-transparent px-1 text-sm font-medium text-gray-700 focus:outline-none"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-gray-600 hover:bg-gray-100"
              aria-label="Tháng sau"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Button
            className="bg-blue-600 hover:bg-blue-700 text-white"
            onClick={handleExportCsv}
            disabled={exportMonthlyCalendar.isPending || !propertyId}
          >
            {exportMonthlyCalendar.isPending ? 'Đang xuất...' : 'Export occupancy'}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="border-gray-200 bg-gray-50">
          <CardHeader className="pb-3">
            <CardTitle className="text-base text-gray-800">
              Bản đồ công suất tháng {String(selectedPeriod.month).padStart(2, '0')}/{selectedPeriod.year}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-7 gap-2">
              {weekDays.map((day) => (
                <div key={day} className="rounded-md bg-gray-100/80 px-2 py-1 text-center text-xs text-gray-600">
                  {day}
                </div>
              ))}
            </div>

            {isLoading ? (
              <div className="rounded-lg border border-gray-200 bg-white/60 p-8 text-center text-sm text-gray-500">
                Đang tải dữ liệu lịch tháng...
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-2">
                {Array.from({ length: leadingBlanks }, (_, i) => (
                  <div key={`blank-${i}`} aria-hidden />
                ))}
                {cells.map((cell) => {
                  const ratio = cell.occupancyRate;
                  const tone = ratio >= 90 ? 'bg-emerald-500/20' : ratio >= 70 ? 'bg-blue-500/20' : 'bg-gray-100';

                  return (
                    <div key={cell.day} className={`rounded-lg border border-gray-200 p-2 ${tone}`}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-gray-700">{cell.day}</span>
                        <span className="text-gray-500">{ratio}%</span>
                      </div>
                      <div className="mt-2 h-1.5 rounded bg-gray-100">
                        <div className="h-1.5 rounded bg-blue-500" style={{ width: `${ratio}%` }} />
                      </div>
                      <div className="mt-2 text-[11px] text-gray-500">
                        CI {cell.checkIn} | CO {cell.checkOut}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-gray-200 bg-gray-50">
          <CardHeader>
            <CardTitle className="text-base text-gray-800">Monthly highlights</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-lg border border-gray-200 bg-white/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-700">Peak nights</span>
                <Badge className="bg-emerald-600/20 text-emerald-700">
                  {data?.summary?.peakOccupancyRate || 0}%
                </Badge>
              </div>
              <p className="mt-1 text-xs text-gray-500">Peak day: {data?.summary?.peakDay || '-'}</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-700">Average occupancy</span>
                <Badge className="bg-blue-600/20 text-blue-700">
                  {data?.summary?.avgOccupancyRate || 0}%
                </Badge>
              </div>
              <p className="mt-1 text-xs text-gray-500">Tính trên toàn bộ số ngày trong tháng.</p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-700">Total rooms</span>
                <Badge className="bg-gray-200 text-gray-700">{data?.totalRooms || 0}</Badge>
              </div>
              <p className="mt-1 text-xs text-gray-500">Số phòng được tính trong occupancy.</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
