'use client';

import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import { useChannelHistory, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { downloadJson } from '@/features/portal/utils/download';

export default function ChannelHistoryPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useChannelHistory(propertyId);
  const { exportChannelHistory, resyncChannels } = usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const matchesResult = !resultFilter || item.result === resultFilter;
      const matchesQuery =
        !q ||
        item.event.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.result.toLowerCase().includes(q);
      return matchesResult && matchesQuery;
    });
  }, [data, search, resultFilter]);

  const rows = filtered.map((item) => [
    new Date(item.timestamp).toISOString().replace('T', ' ').slice(0, 16),
    item.event,
    item.channel,
    <Badge
      key={item.id}
      className={
        item.result === 'Success'
          ? 'bg-emerald-600/20 text-emerald-700'
          : item.result === 'Retrying'
            ? 'bg-orange-600/20 text-orange-700'
            : 'bg-red-600/20 text-red-700'
      }
    >
      {item.result}
    </Badge>,
  ]);

  const failedCount = data.filter((item) => item.result === 'Failed').length;
  const retryingCount = data.filter((item) => item.result === 'Retrying').length;
  const successCount = data.filter((item) => item.result === 'Success').length;

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Chưa có lịch sử đồng bộ',
          description: 'Các sự kiện kết nối, push ARI và pull booking từ OTA sẽ hiển thị tại đây.',
          tag: 'Trống',
        },
      ];
    }
    const latest = data[0];
    return [
      {
        title: failedCount > 0 ? `${failedCount} sự kiện lỗi` : 'Không có lỗi đồng bộ',
        description:
          failedCount > 0
            ? 'Kiểm tra credential hoặc thử "Khởi tạo sync lại" cho các kênh Channex.'
            : `${successCount} sự kiện thành công, ${retryingCount} đang chờ thử lại.`,
        tag: failedCount > 0 ? 'Incident' : 'Ổn định',
      },
      {
        title: `Sự kiện gần nhất: ${latest.event}`,
        description: `Kênh ${latest.channel} — Kết quả: ${latest.result}.`,
        tag: 'Mới nhất',
      },
      {
        title: 'Phạm vi hiển thị',
        description: `Đang lọc ${filtered.length}/${data.length} bản ghi nhật ký.`,
        tag: 'Bộ lọc',
      },
    ];
  }, [data, failedCount, successCount, retryingCount, filtered.length]);

  const handleDownloadRaw = async () => {
    const res = await exportChannelHistory.mutateAsync(propertyId);
    const payload = res?.data ?? {
      generatedAt: new Date().toISOString(),
      total: data.length,
      items: data,
    };
    const today = new Date().toISOString().slice(0, 10);
    downloadJson(`channel-history-${today}.json`, payload);
  };

  return (
    <WorkspacePage
      title="Lịch sử đồng bộ"
      description="Theo dõi tất cả sự kiện đồng bộ giá, tồn phòng và booking theo kênh."
      searchPlaceholder="Tìm theo loại sự kiện, kênh..."
      searchValue={search}
      onSearchChange={setSearch}
      filterOptions={[
        { label: 'Thành công (Success)', value: 'Success' },
        { label: 'Đang thử lại (Retrying)', value: 'Retrying' },
        { label: 'Lỗi (Failed)', value: 'Failed' },
        { label: 'Chưa đồng bộ (Not synced)', value: 'Not synced' },
      ]}
      filterValue={resultFilter}
      onFilterChange={setResultFilter}
      actions={[
        {
          label: 'Tải log RAW',
          variant: 'outline',
          loading: exportChannelHistory.isPending,
          onClick: handleDownloadRaw,
        },
        {
          label: 'Khởi tạo sync lại',
          loading: resyncChannels.isPending,
          onClick: () => resyncChannels.mutate({ propertyId }),
        },
      ]}
      stats={[
        { label: 'Tổng sự kiện', value: String(data.length), hint: 'Lấy từ sync log OTA' },
        {
          label: 'Tỉ lệ thành công',
          value: data.length ? `${Math.round(((data.length - failedCount) / data.length) * 100)}%` : '0%',
          hint: 'Success + Retrying / Total',
        },
        { label: 'Sự kiện lỗi', value: String(failedCount), hint: 'Cần can thiệp thủ công nếu lặp lại' },
      ]}
      columns={['Thời gian', 'Sự kiện', 'Kênh', 'Kết quả']}
      rows={rows}
      insightsTitle="Reliability feed"
      insights={insights}
    />
  );
}
