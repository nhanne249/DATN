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
  useChannelMessages,
  useMessageTemplates,
  usePortalMutation,
} from '@/features/portal/hooks/use-portal';
import { toast } from 'sonner';

const defaultTemplate = { title: '', content: '' };

export default function ChannelMessagesPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useChannelMessages(propertyId);
  const { data: templates = [] } = useMessageTemplates(propertyId);
  const { assignChannelMessage, createMessageTemplate, deleteMessageTemplate } =
    usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [openTemplate, setOpenTemplate] = useState(false);
  const [templateForm, setTemplateForm] = useState(defaultTemplate);

  const [openAssign, setOpenAssign] = useState(false);
  const [assignForm, setAssignForm] = useState({
    messageId: '',
    assignee: '',
    note: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const matchesStatus = !statusFilter || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.bookingCode.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [data, search, statusFilter]);

  const openAssignModal = (messageId?: string) => {
    setAssignForm({
      messageId: messageId || data[0]?.id || '',
      assignee: '',
      note: '',
    });
    setOpenAssign(true);
  };

  const rows = filtered.map((item) => [
    item.bookingCode,
    item.channel,
    item.content,
    <Badge
      key={`status-${item.id}`}
      className={
        item.status === 'Resolved'
          ? 'bg-emerald-600/20 text-emerald-700'
          : item.status === 'Waiting'
            ? 'bg-orange-600/20 text-orange-700'
            : 'bg-blue-600/20 text-blue-700'
      }
    >
      {item.status === 'Resolved' ? 'Đã xử lý' : item.status === 'Waiting' ? 'Chờ xử lý' : item.status}
    </Badge>,
    <Button
      key={`assign-${item.id}`}
      size="sm"
      variant="outline"
      className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
      onClick={() => openAssignModal(item.id)}
    >
      Gán xử lý
    </Button>,
  ]);

  const unresolved = data.filter((item) => item.status !== 'Resolved').length;
  const waitingCount = data.filter((item) => item.status === 'Waiting').length;
  const newCount = data.filter((item) => item.status === 'New').length;

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Hộp thư đang trống',
          description: 'Chưa có sự kiện hoặc tin nhắn OTA nào trong cơ sở hiện tại.',
          tag: 'Trống',
        },
        {
          title: `${templates.length} mẫu phản hồi đã lưu`,
          description: 'Tạo sẵn các mẫu trả lời check-in sớm hoặc hướng dẫn nhận phòng.',
          tag: 'Mẫu',
        },
      ];
    }
    return [
      {
        title: unresolved > 0 ? `${unresolved} tin chưa xử lý` : 'Đã xử lý toàn bộ hộp thư',
        description:
          unresolved > 0
            ? `Gồm ${newCount} tin mới và ${waitingCount} tin đang chờ phản hồi.`
            : 'Tỷ lệ giải quyết hộp thư đạt 100%.',
        tag: unresolved > 0 ? 'Ưu tiên' : 'Hoàn tất',
      },
      {
        title: `${templates.length} mẫu phản hồi khả dụng`,
        description:
          templates.length > 0
            ? 'Có thể sao chép nhanh mẫu phản hồi ở bảng bên dưới.'
            : 'Chưa có mẫu nào — bấm "Tạo mẫu phản hồi" để thêm mới.',
        tag: 'Templates',
      },
      {
        title: 'Phạm vi hiển thị',
        description: `Đang lọc ${filtered.length}/${data.length} bản ghi hộp thư.`,
        tag: 'Bộ lọc',
      },
    ];
  }, [data.length, unresolved, newCount, waitingCount, templates.length, filtered.length]);

  const handleAssignSubmit = () => {
    if (!assignForm.messageId) {
      toast.error('Vui lòng chọn tin nhắn cần gán');
      return;
    }
    if (!assignForm.assignee.trim()) {
      toast.error('Vui lòng nhập tên người/nhóm xử lý');
      return;
    }
    assignChannelMessage.mutate(
      {
        id: assignForm.messageId,
        payload: {
          propertyId,
          assignee: assignForm.assignee.trim(),
          note: assignForm.note.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          setOpenAssign(false);
          setAssignForm({ messageId: '', assignee: '', note: '' });
        },
      },
    );
  };

  const handleTemplateSubmit = () => {
    if (!templateForm.title.trim() || !templateForm.content.trim()) {
      toast.error('Vui lòng nhập tiêu đề và nội dung mẫu');
      return;
    }
    createMessageTemplate.mutate(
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
          Mẫu phản hồi tin nhắn đã lưu ({templates.length})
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
            Chưa có mẫu phản hồi nào. Nhấn &ldquo;Tạo mẫu phản hồi&rdquo; để lưu mẫu dùng lại.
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
                    disabled={deleteMessageTemplate.isPending}
                    onClick={() => deleteMessageTemplate.mutate({ id: tpl.id, propertyId })}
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
        title="Tin nhắn OTA"
        description="Hợp nhất hỏi đáp từ các kênh để bộ phận lễ tân xử lý nhanh."
        searchPlaceholder="Tìm theo mã booking hoặc nội dung..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Mới (New)', value: 'New' },
          { label: 'Chờ xử lý (Waiting)', value: 'Waiting' },
          { label: 'Đã xử lý (Resolved)', value: 'Resolved' },
        ]}
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        actions={[
          {
            label: 'Gán người xử lý',
            variant: 'outline',
            loading: assignChannelMessage.isPending,
            disabled: data.length === 0,
            onClick: () => openAssignModal(),
          },
          {
            label: 'Tạo mẫu phản hồi',
            loading: createMessageTemplate.isPending,
            onClick: () => { setTemplateForm(defaultTemplate); setOpenTemplate(true); },
          },
        ]}
        stats={[
          { label: 'Tin nhắn chưa xử lý', value: String(unresolved), hint: 'Tổng hợp từ sync logs' },
          { label: 'Tổng tin nhắn', value: String(data.length), hint: 'Dữ liệu realtime từ API' },
          {
            label: 'Tỷ lệ giải quyết',
            value: data.length ? `${Math.round(((data.length - unresolved) / data.length) * 100)}%` : '0%',
            hint: 'Tỷ lệ resolved trên tổng tin',
          },
        ]}
        columns={['Mã Booking', 'Kênh', 'Nội dung', 'Trạng thái', 'Thao tác']}
        rows={rows}
        insightsTitle="Ưu tiên hộp thư"
        insights={insights}
        extraContent={templatesPanel}
      />

      <Dialog open={openAssign} onOpenChange={setOpenAssign}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Gán người xử lý tin nhắn</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tin nhắn / Sự kiện</label>
              <select
                value={assignForm.messageId}
                onChange={(e) => setAssignForm({ ...assignForm, messageId: e.target.value })}
                className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {data.map((item) => (
                  <option key={item.id} value={item.id}>
                    [{item.bookingCode}] {item.channel} — {item.content.slice(0, 40)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Người / Bộ phận xử lý</label>
              <Input
                placeholder="VD: Nguyễn Văn A hoặc Lễ tân ca tối"
                value={assignForm.assignee}
                onChange={(e) => setAssignForm({ ...assignForm, assignee: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Ghi chú (tùy chọn)</label>
              <Input
                placeholder="VD: Liên hệ lại khách trước 18:00"
                value={assignForm.note}
                onChange={(e) => setAssignForm({ ...assignForm, note: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setOpenAssign(false)}>Hủy</Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleAssignSubmit} disabled={assignChannelMessage.isPending}>
              {assignChannelMessage.isPending ? 'Đang gán...' : 'Xác nhận gán'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={openTemplate} onOpenChange={setOpenTemplate}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Tạo mẫu phản hồi</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tiêu đề</label>
              <Input
                placeholder="VD: Trả lời check-in sớm"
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
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleTemplateSubmit} disabled={createMessageTemplate.isPending}>
              {createMessageTemplate.isPending ? 'Đang lưu...' : 'Tạo mẫu'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
