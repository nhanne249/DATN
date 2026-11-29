'use client';

import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import { useChannelAllocation, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { ChannelAllocationItem } from '@/features/portal/services/portal.service';
import { toast } from 'sonner';

export default function ChannelAllocationPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useChannelAllocation(propertyId);
  const { recalculateAllocation, upsertAllocationRule } = usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState('');
  const [allocation, setAllocation] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const matchesStatus = !statusFilter || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.roomType.toLowerCase().includes(q) ||
        item.allocation.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [data, search, statusFilter]);

  const openRuleModal = (target?: ChannelAllocationItem) => {
    const chosen = target || data[0];
    if (!chosen) return;
    setSelectedRoomTypeId(chosen.id);
    setAllocation(chosen.allocation || '');
    setOpen(true);
  };

  const handleRoomTypeChange = (roomTypeId: string) => {
    setSelectedRoomTypeId(roomTypeId);
    const matched = data.find((item) => item.id === roomTypeId);
    if (matched) {
      setAllocation(matched.allocation || '');
    }
  };

  const rows = filtered.map((item) => [
    item.roomType,
    item.allocation,
    String(item.availableRooms),
    <Badge
      key={`status-${item.id}`}
      className={
        item.status === 'Balanced'
          ? 'bg-emerald-600/20 text-emerald-700'
          : item.status === 'Tight'
            ? 'bg-orange-600/20 text-orange-700'
            : 'bg-blue-600/20 text-blue-700'
      }
    >
      {item.status === 'Balanced' ? 'Cân bằng' : item.status === 'Tight' ? 'Căng' : item.status}
    </Badge>,
    <Button
      key={`edit-${item.id}`}
      size="sm"
      variant="outline"
      className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
      onClick={() => openRuleModal(item)}
    >
      Cập nhật
    </Button>,
  ]);

  const tightCount = data.filter((item) => item.status === 'Tight').length;
  const balancedCount = data.filter((item) => item.status === 'Balanced').length;
  const totalRooms = data.reduce((sum, item) => sum + item.availableRooms, 0);

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Chưa có hạng phòng',
          description: 'Thêm hạng phòng và mapping OTA để cấu hình phân bổ tồn phòng.',
          tag: 'Khởi tạo',
        },
      ];
    }
    const tightItems = data.filter((item) => item.status === 'Tight');
    return [
      {
        title: tightCount > 0 ? `${tightCount} hạng phòng tồn thấp (Tight)` : 'Không có hạng phòng căng tồn',
        description:
          tightCount > 0
            ? `Cần lưu ý: ${tightItems.map((i) => i.roomType).join(', ')}.`
            : `${balancedCount}/${data.length} hạng phòng đang ở trạng thái cân bằng.`,
        tag: tightCount > 0 ? 'Cảnh báo' : 'Ổn định',
      },
      {
        title: `Tổng tồn ${totalRooms} phòng`,
        description: `Phân bổ trên ${data.length} hạng phòng của cơ sở.`,
        tag: 'Inventory',
      },
      {
        title: 'Phạm vi hiển thị',
        description: `Đang hiển thị ${filtered.length}/${data.length} hạng phòng.`,
        tag: 'Bộ lọc',
      },
    ];
  }, [data, tightCount, balancedCount, totalRooms, filtered.length]);

  const handleUpdateRule = () => {
    if (!selectedRoomTypeId) {
      toast.error('Vui lòng chọn hạng phòng');
      return;
    }
    if (!allocation.trim()) {
      toast.error('Vui lòng nhập allocation');
      return;
    }
    upsertAllocationRule.mutate(
      { propertyId, roomTypeId: selectedRoomTypeId, allocation: allocation.trim() },
      { onSuccess: () => { setOpen(false); setAllocation(''); } },
    );
  };

  return (
    <>
      <WorkspacePage
        title="Quy tắc phân bổ"
        description="Tối ưu số lượng phòng cấp cho từng kênh theo doanh thu và conversion."
        searchPlaceholder="Tìm theo hạng phòng..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Cân bằng (Balanced)', value: 'Balanced' },
          { label: 'Đang tối ưu (Optimizing)', value: 'Optimizing' },
          { label: 'Căng (Tight)', value: 'Tight' },
        ]}
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        actions={[
          {
            label: 'Tính lại allocation',
            variant: 'outline',
            loading: recalculateAllocation.isPending,
            onClick: () => recalculateAllocation.mutate(propertyId),
          },
          {
            label: 'Cập nhật quy tắc',
            loading: upsertAllocationRule.isPending,
            disabled: data.length === 0,
            onClick: () => openRuleModal(),
          },
        ]}
        stats={[
          { label: 'Hạng phòng có rule', value: String(data.length), hint: 'Đồng bộ từ room types + mappings' },
          {
            label: 'Độ lệch inventory',
            value: `${Math.max(0, tightCount * 3)}%`,
            hint: 'Ước tính từ số hạng phòng tight',
          },
          { label: 'Rule cần tối ưu', value: String(tightCount), hint: 'Nhóm cần điều chỉnh allocation' },
        ]}
        columns={['Hạng phòng', 'Tỷ trọng kênh', 'Tồn khả dụng', 'Trạng thái', 'Thao tác']}
        rows={rows}
        insightsTitle="Trợ lý dự báo"
        insights={insights}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Cập nhật quy tắc allocation</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Hạng phòng</label>
              <select
                value={selectedRoomTypeId}
                onChange={(e) => handleRoomTypeChange(e.target.value)}
                className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {data.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.roomType} ({item.availableRooms} phòng)
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tỷ trọng kênh mới</label>
              <Input
                placeholder="VD: 60% Booking.com / 40% Direct"
                value={allocation}
                onChange={(e) => setAllocation(e.target.value)}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setOpen(false)}>Hủy</Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleUpdateRule} disabled={upsertAllocationRule.isPending}>
              {upsertAllocationRule.isPending ? 'Đang lưu...' : 'Cập nhật'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
