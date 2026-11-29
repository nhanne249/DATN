'use client';

import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import {
  useChannelReviews,
  usePortalMutation,
  useReviewTemplates,
} from '@/features/portal/hooks/use-portal';
import { downloadCsv } from '@/features/portal/utils/download';
import { toast } from 'sonner';

const defaultTemplate = { title: '', content: '' };

export default function ChannelReviewsPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useChannelReviews(propertyId);
  const { data: templates = [] } = useReviewTemplates(propertyId);
  const { exportChannelReviews, createReviewTemplate, deleteReviewTemplate } =
    usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [openTemplate, setOpenTemplate] = useState(false);
  const [templateForm, setTemplateForm] = useState(defaultTemplate);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const matchesStatus =
        !statusFilter ||
        (statusFilter === 'Replied' ? item.status === 'Replied' : item.status !== 'Replied');
      const matchesQuery =
        !q ||
        item.bookingCode.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.guestName.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [data, search, statusFilter]);

  const rows = filtered.map((item) => [
    item.bookingCode,
    item.channel,
    `${item.rating.toFixed(1)}/5`,
    <Badge
      key={item.id}
      className={
        item.status === 'Replied'
          ? 'bg-emerald-600/20 text-emerald-700'
          : 'bg-red-600/20 text-red-700'
      }
    >
      {item.status === 'Replied' ? 'Đã phản hồi' : 'Chưa phản hồi'}
    </Badge>,
  ]);

  const repliedCount = data.filter((item) => item.status === 'Replied').length;
  const avgRating = data.length
    ? (data.reduce((sum, item) => sum + item.rating, 0) / data.length).toFixed(1)
    : '0.0';

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Chưa có đánh giá OTA',
          description: 'Hiện chưa có review nào được đồng bộ từ các kênh phân phối.',
          tag: 'Thông tin',
        },
        {
          title: `${templates.length} mẫu phản hồi đã lưu`,
          description: 'Chuẩn bị sẵn mẫu cảm ơn hoặc xin lỗi để sử dụng khi có review mới.',
          tag: 'Templates',
        },
      ];
    }
    const pendingCount = data.length - repliedCount;
    return [
      {
        title: pendingCount > 0 ? `${pendingCount} đánh giá chưa phản hồi` : 'Đã phản hồi 100% đánh giá',
        description:
          pendingCount > 0
            ? 'Ưu tiên trả lời các đánh giá chưa phản hồi để bảo vệ điểm uy tín trên OTA.'
            : 'Tất cả đánh giá hiện có đã được phản hồi.',
        tag: pendingCount > 0 ? 'Cần xử lý' : 'Hoàn tất',
      },
      {
        title: `Điểm trung bình ${avgRating}/5`,
        description: `Tổng hợp từ ${data.length} đánh giá trên các kênh.`,
        tag: 'Rating',
      },
      {
        title: `${templates.length} mẫu reply khả dụng`,
        description: `Đang lọc ${filtered.length}/${data.length} đánh giá.`,
        tag: 'Bộ lọc',
      },
    ];
  }, [data.length, repliedCount, avgRating, templates.length, filtered.length]);

  const handleExportCsv = async () => {
    const res = await exportChannelReviews.mutateAsync(propertyId);
    const items = res?.data?.items ?? data;
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(
      `channel-reviews-${today}.csv`,
      ['Mã Booking', 'Khách hàng', 'Kênh', 'Điểm đánh giá', 'Trạng thái'],
      items.map((item: any) => [
        item.bookingCode,
        item.guestName,
        item.channel,
        item.rating,
        item.status,
      ]),
    );
  };

  const handleTemplateSubmit = () => {
    if (!templateForm.title.trim() || !templateForm.content.trim()) {
      toast.error('Vui lòng nhập tiêu đề và nội dung mẫu');
      return;
    }
    createReviewTemplate.mutate(
      { propertyId, title: templateForm.title.trim(), content: templateForm.content.trim() },
      { onSuccess: () => { setOpenTemplate(false); setTemplateForm(defaultTemplate); } },
    );
  };

  const handleCopyTemplate = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      toast.success('Đã sao chép nội dung mẫu');
    } catch {
      toast.error('Không thể sao chép tự động');
    }
  };

  const templatesPanel = (
    <Card className="border-gray-200 bg-gray-50">
      <CardHeader className="pb-3 flex flex-row items-center justify-between">
        <CardTitle className="text-base text-gray-900">
          Mẫu phản hồi đánh giá đã lưu ({templates.length})
        </CardTitle>
        <Button
          size="sm"
          variant="outline"
          className="border-gray-300 bg-white text-gray-700"
          onClick={() => { setTemplateForm(defaultTemplate); setOpenTemplate(true); }}
        >
          + Thêm mẫu
        </Button>
      </CardHeader>
      <CardContent>
        {templates.length === 0 ? (
          <p className="text-sm text-gray-500">
            Chưa có mẫu phản hồi đánh giá nào. Nhấn &ldquo;Tạo mẫu reply&rdquo; để lưu mẫu dùng lại.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {templates.map((tpl) => (
              <div key={tpl.id} className="rounded-lg border border-gray-200 bg-white p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm font-medium text-gray-900">{tpl.title}</h4>
                  <Badge className="bg-emerald-600/20 text-emerald-700 shrink-0">{tpl.status}</Badge>
                </div>
                <p className="text-xs text-gray-600 whitespace-pre-line line-clamp-3">{tpl.content}</p>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
                    onClick={() => handleCopyTemplate(tpl.content)}
                  >
                    Sao chép
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs border-red-200 bg-white text-red-600 hover:bg-red-50"
                    disabled={deleteReviewTemplate.isPending}
                    onClick={() => deleteReviewTemplate.mutate({ id: tpl.id, propertyId })}
                  >
                    Xóa
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <>
      <WorkspacePage
        title="Đánh giá kênh"
        description="Theo dõi điểm đánh giá và quản lý phản hồi để bảo vệ ranking OTA."
        searchPlaceholder="Tìm theo mã booking, kênh..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Đã phản hồi', value: 'Replied' },
          { label: 'Chưa phản hồi', value: 'Pending' },
        ]}
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        actions={[
          {
            label: 'Xuất báo cáo',
            variant: 'outline',
            loading: exportChannelReviews.isPending,
            onClick: handleExportCsv,
          },
          {
            label: 'Tạo mẫu reply',
            loading: createReviewTemplate.isPending,
            onClick: () => { setTemplateForm(defaultTemplate); setOpenTemplate(true); },
          },
        ]}
        stats={[
          { label: 'Rating trung bình', value: `${avgRating}/5`, hint: 'Tổng hợp trên booking có source' },
          { label: 'Đánh giá chưa phản hồi', value: String(data.length - repliedCount), hint: 'Cần follow-up' },
          {
            label: 'Phản hồi trong 24h',
            value: data.length ? `${Math.round((repliedCount / data.length) * 100)}%` : '0%',
            hint: 'Tỷ lệ review đã replied',
          },
        ]}
        columns={['Booking', 'Kênh', 'Rating', 'Trạng thái']}
        rows={rows}
        insightsTitle="Ghi chú danh tiếng"
        insights={insights}
        extraContent={templatesPanel}
      />

      <Dialog open={openTemplate} onOpenChange={setOpenTemplate}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Tạo mẫu phản hồi đánh giá</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tiêu đề</label>
              <Input
                placeholder="VD: Cảm ơn đánh giá tích cực"
                value={templateForm.title}
                onChange={(e) => setTemplateForm({ ...templateForm, title: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Nội dung</label>
              <textarea
                rows={4}
                placeholder="Nhập nội dung mẫu phản hồi..."
                value={templateForm.content}
                onChange={(e) => setTemplateForm({ ...templateForm, content: e.target.value })}
                className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setOpenTemplate(false)}>Hủy</Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleTemplateSubmit} disabled={createReviewTemplate.isPending}>
              {createReviewTemplate.isPending ? 'Đang lưu...' : 'Tạo mẫu'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
