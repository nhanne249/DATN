'use client';

import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import { useChannelRestrictions, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { ChannelRestrictionItem } from '@/features/portal/services/portal.service';
import { toast } from 'sonner';

const defaultForm = { rule: '', channel: '', scope: '', value: '', status: 'Draft' };

export default function ChannelRestrictionsPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useChannelRestrictions(propertyId);
  const {
    createChannelRestriction,
    updateChannelRestriction,
    bulkApplyRestrictions,
    deleteChannelRestriction,
  } = usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ChannelRestrictionItem | null>(null);
  const [form, setForm] = useState(defaultForm);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const matchesStatus = !statusFilter || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.rule.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.scope.toLowerCase().includes(q) ||
        item.value.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [data, search, statusFilter]);

  const openCreateDialog = () => {
    setEditingItem(null);
    setForm(defaultForm);
    setOpen(true);
  };

  const openEditDialog = (item: ChannelRestrictionItem) => {
    setEditingItem(item);
    setForm({
      rule: item.rule,
      channel: item.channel,
      scope: item.scope,
      value: item.value,
      status: item.status || 'Draft',
    });
    setOpen(true);
  };

  const handleToggleStatus = (item: ChannelRestrictionItem) => {
    const nextStatus = item.status === 'Enabled' ? 'Draft' : 'Enabled';
    updateChannelRestriction.mutate({
      id: item.id,
      payload: { propertyId, status: nextStatus },
    });
  };

  const rows = filtered.map((item) => [
    item.rule,
    item.channel,
    item.scope,
    item.value,
    <Badge
      key={`status-${item.id}`}
      className={
        item.status === 'Enabled'
          ? 'bg-emerald-600/20 text-emerald-700'
          : item.status === 'Draft'
            ? 'bg-gray-200 text-gray-700'
            : 'bg-orange-600/20 text-orange-700'
      }
    >
      {item.status === 'Enabled' ? 'Đang hoạt động' : item.status === 'Draft' ? 'Nháp' : item.status}
    </Badge>,
    <div key={`actions-${item.id}`} className="flex flex-wrap items-center gap-1.5">
      <Button
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
        disabled={updateChannelRestriction.isPending}
        onClick={() => handleToggleStatus(item)}
      >
        {item.status === 'Enabled' ? 'Tạm tắt' : 'Kích hoạt'}
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
        onClick={() => openEditDialog(item)}
      >
        Sửa
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs border-red-200 bg-white text-red-600 hover:bg-red-50"
        disabled={deleteChannelRestriction.isPending}
        onClick={() => deleteChannelRestriction.mutate({ id: item.id, propertyId })}
      >
        Xóa
      </Button>
    </div>,
  ]);

  const enabledCount = data.filter((item) => item.status === 'Enabled').length;
  const channelCount = new Set(data.map((item) => item.channel)).size;
  const draftCount = data.filter((item) => item.status === 'Draft').length;

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Chưa có rule hạn chế',
          description: 'Tạo rule Minimum stay hoặc Stop sell để kiểm soát inventory theo từng kênh OTA.',
          tag: 'Khởi tạo',
        },
      ];
    }
    return [
      {
        title: `${enabledCount} rule đang bật`,
        description: `Đang áp dụng trên ${channelCount} kênh phân phối của cơ sở.`,
        tag: enabledCount > 0 ? 'Hoạt động' : 'Lưu ý',
      },
      {
        title: draftCount > 0 ? `${draftCount} rule ở trạng thái nháp` : 'Không có rule tồn đọng',
        description:
          draftCount > 0
            ? 'Bạn có thể kích hoạt từng dòng hoặc bấm "Áp dụng hàng loạt".'
            : 'Tất cả rule hạn chế đã được triển khai.',
        tag: draftCount > 0 ? 'Chờ duyệt' : 'Sẵn sàng',
      },
      {
        title: 'Phạm vi hiển thị',
        description: `Đang hiển thị ${filtered.length}/${data.length} rule theo bộ lọc hiện tại.`,
        tag: 'Bộ lọc',
      },
    ];
  }, [data.length, enabledCount, channelCount, draftCount, filtered.length]);

  const handleSubmit = () => {
    if (!form.rule.trim() || !form.channel.trim() || !form.scope.trim() || !form.value.trim()) {
      toast.error('Vui lòng nhập đầy đủ thông tin hạn chế');
      return;
    }

    if (editingItem) {
      updateChannelRestriction.mutate(
        {
          id: editingItem.id,
          payload: {
            propertyId,
            rule: form.rule.trim(),
            channel: form.channel.trim(),
            scope: form.scope.trim(),
            value: form.value.trim(),
            status: form.status,
          },
        },
        {
          onSuccess: () => {
            setOpen(false);
            setEditingItem(null);
            setForm(defaultForm);
          },
        },
      );
      return;
    }

    createChannelRestriction.mutate(
      {
        propertyId,
        rule: form.rule.trim(),
        channel: form.channel.trim(),
        scope: form.scope.trim(),
        value: form.value.trim(),
        status: form.status,
      },
      {
        onSuccess: () => {
          setOpen(false);
          setForm(defaultForm);
        },
      },
    );
  };

  return (
    <>
      <WorkspacePage
        title="Hạn chế OTA"
        description="Quản lý các rule hạn chế bán phòng theo ngày và theo kênh."
        searchPlaceholder="Tìm theo tên rule hoặc kênh..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Đang hoạt động', value: 'Enabled' },
          { label: 'Nháp', value: 'Draft' },
        ]}
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        actions={[
          {
            label: 'Áp dụng hàng loạt',
            variant: 'outline',
            loading: bulkApplyRestrictions.isPending,
            disabled: draftCount === 0,
            onClick: () =>
              bulkApplyRestrictions.mutate({
                propertyId,
                ids: data.filter((d) => d.status !== 'Enabled').map((d) => d.id),
                status: 'Enabled',
              }),
          },
          {
            label: 'Thêm hạn chế',
            loading: createChannelRestriction.isPending,
            onClick: openCreateDialog,
          },
        ]}
        stats={[
          { label: 'Rule đang hoạt động', value: `${enabledCount}/${data.length}`, hint: 'Đang áp dụng trên hệ thống' },
          { label: 'Số kênh', value: String(channelCount), hint: 'Kênh có rule hạn chế' },
          { label: 'Rule đang nháp', value: String(draftCount), hint: 'Chưa được áp dụng' },
        ]}
        columns={['Tên rule', 'Kênh', 'Phạm vi', 'Giá trị', 'Trạng thái', 'Thao tác']}
        rows={rows}
        insightsTitle="Phân tích hạn chế"
        insights={insights}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-gray-900">
              {editingItem ? 'Cập nhật hạn chế kênh' : 'Thêm hạn chế kênh'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            {[
              { key: 'rule', label: 'Tên rule', placeholder: 'VD: Minimum stay' },
              { key: 'channel', label: 'Kênh', placeholder: 'VD: Booking.com' },
              { key: 'scope', label: 'Phạm vi', placeholder: 'VD: Deluxe Double' },
              { key: 'value', label: 'Giá trị', placeholder: 'VD: 2 nights' },
            ].map(({ key, label, placeholder }) => (
              <div key={key} className="space-y-1.5">
                <label className="text-xs font-medium text-gray-500">{label}</label>
                <Input
                  placeholder={placeholder}
                  value={(form as Record<string, string>)[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  className="bg-white border-gray-200 text-gray-900"
                />
              </div>
            ))}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Trạng thái</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="Draft">Nháp</option>
                <option value="Enabled">Đang hoạt động</option>
              </select>
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button
              variant="outline"
              className="border-gray-300 text-gray-600 hover:bg-gray-100"
              onClick={() => setOpen(false)}
            >
              Hủy
            </Button>
            <Button
              className="bg-blue-600 hover:bg-blue-700 text-white"
              onClick={handleSubmit}
              disabled={createChannelRestriction.isPending || updateChannelRestriction.isPending}
            >
              {createChannelRestriction.isPending || updateChannelRestriction.isPending
                ? 'Đang lưu...'
                : editingItem
                  ? 'Lưu thay đổi'
                  : 'Tạo hạn chế'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
