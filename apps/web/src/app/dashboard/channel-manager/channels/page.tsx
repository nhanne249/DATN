'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import { useOtaChannels } from '@/features/ota/hooks/use-ota';
import { usePortalMutation } from '@/features/portal/hooks/use-portal';
import { toast } from 'sonner';

const defaultForm = { name: '', type: 'channex' };

export default function ChannelListPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data: channels = [] } = useOtaChannels(propertyId);
  const { connectChannel, refreshChannel } = usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(defaultForm);

  const [refreshDialogOpen, setRefreshDialogOpen] = useState(false);
  const [selectedRefreshTarget, setSelectedRefreshTarget] = useState<string>('ALL_CHANNEX');
  const [refreshingAll, setRefreshingAll] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels.filter((channel) => {
      const matchesStatus =
        !statusFilter ||
        (statusFilter === 'active' ? channel.isActive : !channel.isActive);
      const matchesQuery =
        !q ||
        channel.name.toLowerCase().includes(q) ||
        channel.type.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [channels, search, statusFilter]);

  const rows = filtered.map((channel) => [
    <div>
      <div className="font-medium text-gray-900">{channel.name}</div>
      <div className="text-xs text-gray-400">{channel.type}</div>
    </div>,
    channel.isActive ? 'Đã kết nối' : 'Ngắt kết nối',
    channel.lastSyncAt ? format(new Date(channel.lastSyncAt), 'HH:mm dd/MM') : '—',
    <Badge
      key={channel.id}
      className={channel.isActive ? 'bg-emerald-600/20 text-emerald-700' : 'bg-red-600/20 text-red-700'}
    >
      {channel.isActive ? 'Hoạt động' : 'Offline'}
    </Badge>,
    <Button
      key={`refresh-${channel.id}`}
      size="sm"
      variant="outline"
      className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
      disabled={refreshChannel.isPending || refreshingAll}
      onClick={() => refreshChannel.mutate({ id: channel.id, propertyId })}
    >
      Làm mới
    </Button>,
  ]);

  const connected = channels.filter((channel) => channel.isActive).length;
  const activeChannexChannels = channels.filter((c) => c.isActive && c.type === 'channex');

  const insights = useMemo(() => {
    if (channels.length === 0) {
      return [
        {
          title: 'Chưa kết nối kênh OTA',
          description: 'Bấm "Kết nối kênh mới" để thêm Channex hoặc kênh OTA cho cơ sở.',
          tag: 'Khởi tạo',
        },
      ];
    }
    const neverSynced = channels.filter((c) => c.isActive && !c.lastSyncAt).length;
    const offlineCount = channels.length - connected;
    return [
      {
        title: `${connected}/${channels.length} kênh đang hoạt động`,
        description:
          offlineCount > 0
            ? `${offlineCount} kênh đang ngắt kết nối — kiểm tra credential hoặc làm mới trạng thái.`
            : 'Tất cả kênh đã kết nối bình thường.',
        tag: offlineCount > 0 ? 'Cần kiểm tra' : 'Ổn định',
      },
      {
        title: `${activeChannexChannels.length} kênh Channex active`,
        description:
          activeChannexChannels.length > 0
            ? 'Hỗ trợ kéo booking và đẩy ARI tự động qua Channex.'
            : 'Chưa có kênh Channex nào đang hoạt động.',
        tag: 'Channex',
      },
      {
        title: neverSynced > 0 ? `${neverSynced} kênh chưa từng đồng bộ` : 'Đã có lịch sử đồng bộ',
        description:
          neverSynced > 0
            ? 'Bấm "Làm mới" ở từng kênh hoặc "Làm mới trạng thái" để đồng bộ lần đầu.'
            : 'Theo dõi chi tiết thời gian sync tại cột Lần đồng bộ.',
        tag: 'Sync',
      },
    ];
  }, [channels, connected, activeChannexChannels.length]);

  const handleOpenRefreshModal = () => {
    setSelectedRefreshTarget(
      activeChannexChannels.length > 0 ? 'ALL_CHANNEX' : channels[0]?.id || '',
    );
    setRefreshDialogOpen(true);
  };

  const handleConfirmRefresh = async () => {
    if (selectedRefreshTarget === 'ALL_CHANNEX') {
      if (activeChannexChannels.length === 0) {
        toast.info('Không có kênh Channex nào đang hoạt động');
        return;
      }
      setRefreshingAll(true);
      try {
        await Promise.all(
          activeChannexChannels.map((ch) =>
            refreshChannel.mutateAsync({ id: ch.id, propertyId }),
          ),
        );
        setRefreshDialogOpen(false);
      } finally {
        setRefreshingAll(false);
      }
      return;
    }

    if (!selectedRefreshTarget) return;
    await refreshChannel.mutateAsync(
      { id: selectedRefreshTarget, propertyId },
      { onSuccess: () => setRefreshDialogOpen(false) },
    );
  };

  const handleConnect = () => {
    if (!form.name.trim() || !form.type.trim()) {
      toast.error('Vui lòng nhập tên và loại kênh');
      return;
    }
    connectChannel.mutate(
      { propertyId, name: form.name.trim(), type: form.type.trim() },
      { onSuccess: () => { setOpen(false); setForm(defaultForm); } },
    );
  };

  return (
    <>
      <WorkspacePage
        title="Danh sách kênh"
        description="Giám sát trạng thái kết nối và tần suất đồng bộ từng kênh phân phối."
        searchPlaceholder="Tìm tên kênh..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Hoạt động', value: 'active' },
          { label: 'Offline', value: 'inactive' },
        ]}
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        actions={[
          {
            label: 'Làm mới trạng thái',
            variant: 'outline',
            loading: refreshChannel.isPending || refreshingAll,
            disabled: channels.length === 0,
            onClick: handleOpenRefreshModal,
          },
          {
            label: 'Kết nối kênh mới',
            loading: connectChannel.isPending,
            onClick: () => { setForm(defaultForm); setOpen(true); },
          },
        ]}
        stats={[
          { label: 'Kênh đang kết nối', value: `${connected}/${channels.length}`, hint: 'Cập nhật theo OTA API' },
          { label: 'Tổng kênh', value: String(channels.length), hint: 'Đã map vào property hiện tại' },
          { label: 'Kênh ngừng kết nối', value: String(channels.length - connected), hint: 'Cần kiểm tra credential' },
        ]}
        columns={['Kênh', 'Trạng thái', 'Lần đồng bộ', 'Health', 'Thao tác']}
        rows={rows}
        insightsTitle="Luồng vận hành"
        insights={insights}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Kết nối kênh mới</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tên kênh</label>
              <Input
                placeholder="VD: Booking.com, Agoda..."
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Loại kênh</label>
              <Input
                placeholder="VD: channex, custom_ota..."
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setOpen(false)}>Hủy</Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleConnect} disabled={connectChannel.isPending}>
              {connectChannel.isPending ? 'Đang kết nối...' : 'Kết nối'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refreshDialogOpen} onOpenChange={setRefreshDialogOpen}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Làm mới trạng thái kênh</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <label className="text-xs font-medium text-gray-500">Chọn kênh cần làm mới</label>
            <select
              value={selectedRefreshTarget}
              onChange={(e) => setSelectedRefreshTarget(e.target.value)}
              className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {activeChannexChannels.length > 0 ? (
                <option value="ALL_CHANNEX">
                  Tất cả kênh Channex đang hoạt động ({activeChannexChannels.length})
                </option>
              ) : null}
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} ({ch.type}) {ch.isActive ? '— Hoạt động' : '— Offline'}
                </option>
              ))}
            </select>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setRefreshDialogOpen(false)}>Hủy</Button>
            <Button
              className="bg-blue-600 hover:bg-blue-700 text-white"
              onClick={handleConfirmRefresh}
              disabled={refreshChannel.isPending || refreshingAll || !selectedRefreshTarget}
            >
              {refreshChannel.isPending || refreshingAll ? 'Đang làm mới...' : 'Làm mới ngay'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
