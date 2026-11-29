'use client';

import { useMemo, useState } from 'react';
import { formatMoney } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import { useDynamicPricing, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { toast } from 'sonner';

export default function DynamicPricingPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useDynamicPricing(propertyId);
  const { simulateDynamicPricing, applyDynamicPricing } = usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [openSim, setOpenSim] = useState(false);
  const [simPercent, setSimPercent] = useState('3');

  const [openApply, setOpenApply] = useState(false);
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState('');
  const [applyPercent, setApplyPercent] = useState('0');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const matchesStatus = !statusFilter || item.status === statusFilter;
      const matchesQuery = !q || item.roomType.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [data, search, statusFilter]);

  const openApplyModal = (roomTypeId?: string) => {
    const chosen = data.find((d) => d.id === roomTypeId) || data[0];
    if (!chosen) return;
    setSelectedRoomTypeId(chosen.id);
    setApplyPercent(String(chosen.adjustmentPercent));
    setOpenApply(true);
  };

  const handleRoomTypeSelect = (roomTypeId: string) => {
    setSelectedRoomTypeId(roomTypeId);
    const chosen = data.find((d) => d.id === roomTypeId);
    if (chosen) {
      setApplyPercent(String(chosen.adjustmentPercent));
    }
  };

  const rows = filtered.map((item) => [
    item.roomType,
    `${formatMoney(item.currentPrice)} VND`,
    `${item.adjustmentPercent >= 0 ? '+' : ''}${item.adjustmentPercent}%`,
    <Badge
      key={`status-${item.id}`}
      className={
        item.status === 'Applied'
          ? 'bg-emerald-600/20 text-emerald-700'
          : item.status === 'Review'
            ? 'bg-orange-600/20 text-orange-700'
            : 'bg-blue-600/20 text-blue-700'
      }
    >
      {item.status === 'Applied'
        ? 'Đã áp dụng'
        : item.status === 'Review'
          ? 'Cần xem xét'
          : item.status === 'Suggested'
            ? 'Đề xuất'
            : item.status}
    </Badge>,
    <Button
      key={`apply-${item.id}`}
      size="sm"
      variant="outline"
      className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
      disabled={applyDynamicPricing.isPending}
      onClick={() => openApplyModal(item.id)}
    >
      Áp dụng
    </Button>,
  ]);

  const appliedCount = data.filter((item) => item.status === 'Applied').length;
  const reviewCount = data.filter((item) => item.status === 'Review').length;
  const suggestedCount = data.filter((item) => item.status === 'Suggested').length;

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Chưa có dữ liệu hạng phòng',
          description: 'Thêm hạng phòng để nhận đề xuất giá linh hoạt theo nhu cầu đặt phòng.',
          tag: 'Khởi tạo',
        },
      ];
    }
    return [
      {
        title: reviewCount > 0 ? `${reviewCount} hạng phòng cần xem xét` : 'Không có đề xuất giảm sâu',
        description:
          reviewCount > 0
            ? 'Mức đề xuất đang âm > 3%, kiểm tra lại công suất trước khi áp dụng.'
            : `${suggestedCount} đề xuất sẵn sàng áp dụng và ${appliedCount} hạng phòng đã áp dụng.`,
        tag: reviewCount > 0 ? 'Review' : 'Ổn định',
      },
      {
        title: `${appliedCount}/${data.length} hạng phòng đã áp dụng`,
        description: 'Chọn từng dòng hoặc bấm "Áp dụng ngay" để chọn hạng phòng muốn điều chỉnh.',
        tag: 'Trạng thái',
      },
      {
        title: 'Phạm vi hiển thị',
        description: `Đang hiển thị ${filtered.length}/${data.length} hạng phòng.`,
        tag: 'Bộ lọc',
      },
    ];
  }, [data.length, reviewCount, suggestedCount, appliedCount, filtered.length]);

  const handleSimulation = () => {
    const percent = Number(simPercent);
    if (Number.isNaN(percent) || percent < -90 || percent > 500) {
      toast.error('Hệ số phần trăm phải từ -90 đến 500');
      return;
    }
    simulateDynamicPricing.mutate(
      { propertyId, percent },
      { onSuccess: () => setOpenSim(false) },
    );
  };

  const handleConfirmApply = () => {
    if (!selectedRoomTypeId) {
      toast.error('Vui lòng chọn hạng phòng');
      return;
    }
    const adjustmentPercent = Number(applyPercent);
    if (Number.isNaN(adjustmentPercent) || adjustmentPercent < -90 || adjustmentPercent > 500) {
      toast.error('Tỷ lệ điều chỉnh phải từ -90% đến 500%');
      return;
    }
    applyDynamicPricing.mutate(
      { propertyId, roomTypeId: selectedRoomTypeId, adjustmentPercent },
      { onSuccess: () => setOpenApply(false) },
    );
  };

  const selectedRoomType = data.find((item) => item.id === selectedRoomTypeId);
  const parsedApplyPercent = Number(applyPercent);
  const previewPrice =
    selectedRoomType && !Number.isNaN(parsedApplyPercent)
      ? Math.max(0, Math.round(selectedRoomType.currentPrice * (1 + parsedApplyPercent / 100)))
      : null;

  return (
    <>
      <WorkspacePage
        title="Giá linh hoạt"
        description="Quản lý bộ quy tắc điều chỉnh giá theo công suất, lead time và sự kiện."
        searchPlaceholder="Tìm theo hạng phòng..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Đề xuất (Suggested)', value: 'Suggested' },
          { label: 'Đã áp dụng (Applied)', value: 'Applied' },
          { label: 'Cần xem xét (Review)', value: 'Review' },
        ]}
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        actions={[
          {
            label: 'Thử nghiệm simulation',
            variant: 'outline',
            loading: simulateDynamicPricing.isPending,
            onClick: () => { setSimPercent('3'); setOpenSim(true); },
          },
          {
            label: 'Áp dụng ngay',
            loading: applyDynamicPricing.isPending,
            disabled: data.length === 0,
            onClick: () => openApplyModal(),
          },
        ]}
        stats={[
          { label: 'Rule pricing đang chạy', value: String(data.length), hint: 'Mỗi room type 1 đề xuất giá' },
          {
            label: 'Giá trị ADR dự kiến',
            value:
              data.length > 0
                ? `${Math.round(data.reduce((sum, item) => sum + item.currentPrice, 0) / data.length).toLocaleString('vi-VN')} VND`
                : '0 VND',
            hint: 'Giá trung bình trên các room type',
          },
          { label: 'Cảnh báo overprice', value: String(reviewCount), hint: 'Cần review thủ công' },
        ]}
        columns={['Hạng phòng', 'Giá hiện tại', 'Điều chỉnh', 'Trạng thái', 'Thao tác']}
        rows={rows}
        insightsTitle="Bảng điều khiển giá"
        insights={insights}
      />

      <Dialog open={openSim} onOpenChange={setOpenSim}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Thử nghiệm điều chỉnh giá</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <label className="text-xs font-medium text-gray-500">Hệ số điều chỉnh (%)</label>
            <Input
              type="number"
              placeholder="VD: 3"
              value={simPercent}
              onChange={(e) => setSimPercent(e.target.value)}
              className="bg-white border-gray-200 text-gray-900"
            />
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setOpenSim(false)}>Hủy</Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleSimulation} disabled={simulateDynamicPricing.isPending}>
              {simulateDynamicPricing.isPending ? 'Đang chạy...' : 'Chạy simulation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openApply} onOpenChange={setOpenApply}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Áp dụng giá linh hoạt</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Hạng phòng</label>
              <select
                value={selectedRoomTypeId}
                onChange={(e) => handleRoomTypeSelect(e.target.value)}
                className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {data.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.roomType} ({formatMoney(item.currentPrice)} VND)
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tỷ lệ điều chỉnh (%)</label>
              <Input
                type="number"
                value={applyPercent}
                onChange={(e) => setApplyPercent(e.target.value)}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
            {previewPrice !== null ? (
              <p className="text-xs text-gray-600">
                Giá mới dự kiến: <span className="font-semibold text-gray-900">{formatMoney(previewPrice)} VND</span>
              </p>
            ) : null}
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setOpenApply(false)}>Hủy</Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleConfirmApply} disabled={applyDynamicPricing.isPending}>
              {applyDynamicPricing.isPending ? 'Đang áp dụng...' : 'Xác nhận áp dụng'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
