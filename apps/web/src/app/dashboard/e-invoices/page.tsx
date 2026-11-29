'use client';

import { useMemo, useState } from 'react';
import { formatMoney, sumBy } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import { useEInvoices, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { toast } from 'sonner';

const defaultForm = { customerName: '', total: '', bookingCode: '' };

export default function EInvoicePage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useEInvoices(propertyId);
  const { createEInvoice, updateEInvoice, deleteEInvoice, syncEInvoices } =
    usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(defaultForm);
  const [lastSyncInfo, setLastSyncInfo] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const matchesStatus = !statusFilter || item.status === statusFilter;
      const matchesQuery =
        !q ||
        item.invoiceNo.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [data, search, statusFilter]);

  const handleCreate = () => {
    if (!form.customerName.trim() || !form.total) {
      toast.error('Vui lòng nhập tên khách hàng và tổng tiền');
      return;
    }
    const total = Number(form.total);
    if (Number.isNaN(total) || total <= 0) {
      toast.error('Tổng tiền không hợp lệ');
      return;
    }
    createEInvoice.mutate(
      { propertyId, customerName: form.customerName.trim(), total, bookingCode: form.bookingCode.trim() || undefined },
      { onSuccess: () => { setOpen(false); setForm(defaultForm); } },
    );
  };

  const handleSync = async () => {
    const res = await syncEInvoices.mutateAsync(propertyId);
    const payload = res?.data;
    if (payload?.message) {
      setLastSyncInfo(payload.message);
    }
  };

  const rows = filtered.map((item) => [
    item.invoiceNo,
    item.customerName,
    `${formatMoney(item.total)} VND`,
    <Badge
      key={`status-${item.id}`}
      className={
        item.status === 'Issued'
          ? 'bg-emerald-600/20 text-emerald-700'
          : item.status === 'Rejected'
            ? 'bg-red-600/20 text-red-700'
            : 'bg-orange-600/20 text-orange-700'
      }
    >
      {item.status === 'Issued'
        ? 'Đã phát hành'
        : item.status === 'Rejected'
          ? 'Bị từ chối'
          : item.status === 'Pending sign'
            ? 'Chờ ký số'
            : item.status}
    </Badge>,
    item.source === 'manual' ? (
      <div key={`actions-${item.id}`} className="flex flex-wrap items-center gap-1.5">
        {item.status !== 'Issued' ? (
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50"
            disabled={updateEInvoice.isPending}
            onClick={() =>
              updateEInvoice.mutate({
                id: item.id,
                payload: { propertyId, status: 'Issued' },
              })
            }
          >
            Phát hành / Ký số
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs border-red-200 bg-white text-red-600 hover:bg-red-50"
          disabled={deleteEInvoice.isPending}
          onClick={() => deleteEInvoice.mutate({ id: item.id, propertyId })}
        >
          Xóa nháp
        </Button>
      </div>
    ) : (
      <span key={`readonly-${item.id}`} className="text-xs text-gray-400">
        Từ thanh toán
      </span>
    ),
  ]);

  const issued = data.filter((item) => item.status === 'Issued').length;
  const pendingCount = data.filter((item) => item.status === 'Pending sign').length;
  const rejectedCount = data.filter((item) => item.status === 'Rejected').length;
  const manualCount = data.filter((item) => item.source === 'manual').length;

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Chưa có hóa đơn điện tử',
          description: 'Tạo hóa đơn thủ công hoặc ghi nhận thanh toán hoàn tất để lập hóa đơn.',
          tag: 'Trống',
        },
      ];
    }
    return [
      {
        title: pendingCount > 0 ? `${pendingCount} hóa đơn chờ ký số` : 'Không còn hóa đơn chờ ký',
        description:
          lastSyncInfo ||
          (manualCount > 0
            ? `Có ${manualCount} hóa đơn nháp nội bộ có thể ký số phát hành trực tiếp.`
            : 'Các giao dịch thanh toán sẵn sàng xuất hóa đơn khi cấu hình NCC.'),
        tag: pendingCount > 0 ? 'Chờ xử lý' : 'Hoàn tất',
      },
      {
        title: `${issued} hóa đơn đã phát hành`,
        description: `Tổng giá trị toàn bộ danh sách: ${formatMoney(sumBy(data, (i) => i.total))} VND.`,
        tag: 'Phát hành',
      },
      {
        title: rejectedCount > 0 ? `${rejectedCount} hóa đơn bị từ chối` : 'Phạm vi hiển thị',
        description:
          rejectedCount > 0
            ? 'Kiểm tra lại thông tin khách hàng và tổng tiền các hóa đơn bị từ chối.'
            : `Đang lọc ${filtered.length}/${data.length} hóa đơn.`,
        tag: rejectedCount > 0 ? 'Cảnh báo' : 'Bộ lọc',
      },
    ];
  }, [data, pendingCount, lastSyncInfo, manualCount, issued, rejectedCount, filtered.length]);

  return (
    <>
      <WorkspacePage
        title="Hóa đơn điện tử"
        description="Theo dõi vòng đời hóa đơn, ký số nội bộ và ghi nhận hàng chờ đồng bộ nhà cung cấp."
        searchPlaceholder="Tìm mã hóa đơn hoặc tên khách..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Chờ ký số (Pending sign)', value: 'Pending sign' },
          { label: 'Đã phát hành (Issued)', value: 'Issued' },
          { label: 'Bị từ chối (Rejected)', value: 'Rejected' },
        ]}
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        actions={[
          {
            label: 'Đồng bộ NCC',
            variant: 'outline',
            loading: syncEInvoices.isPending,
            onClick: handleSync,
          },
          {
            label: 'Tạo hóa đơn',
            loading: createEInvoice.isPending,
            onClick: () => { setForm(defaultForm); setOpen(true); },
          },
        ]}
        stats={[
          {
            label: 'Hóa đơn',
            value: String(data.length),
            hint: `${issued} đã phát hành`,
          },
          {
            label: 'Giá trị phát hành',
            value: `${formatMoney(sumBy(data, (item) => item.total))} VND`,
            hint: 'Tổng giá trị hóa đơn từ payment data',
          },
          {
            label: 'Tỷ lệ lỗi ký số',
            value: data.length
              ? `${Math.round((rejectedCount / data.length) * 100)}%`
              : '0%',
            hint: 'Tỷ lệ hóa đơn bị reject',
          },
        ]}
        columns={['Mã hóa đơn', 'Khách hàng', 'Tổng tiền', 'Trạng thái', 'Thao tác']}
        rows={rows}
        insightsTitle="Giám sát tuân thủ"
        insights={insights}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Tạo hóa đơn điện tử</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tên khách hàng</label>
              <Input
                placeholder="VD: Công ty ABC"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tổng tiền (VND)</label>
              <Input
                type="number"
                placeholder="VD: 1500000"
                value={form.total}
                onChange={(e) => setForm({ ...form, total: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Mã booking (tùy chọn)</label>
              <Input
                placeholder="VD: BK-2024-001"
                value={form.bookingCode}
                onChange={(e) => setForm({ ...form, bookingCode: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100" onClick={() => setOpen(false)}>Hủy</Button>
            <Button className="bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreate} disabled={createEInvoice.isPending}>
              {createEInvoice.isPending ? 'Đang tạo...' : 'Tạo hóa đơn'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
