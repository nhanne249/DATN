'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { WorkspacePage } from '@/components/dashboard/workspace-page';
import { useAuthStore } from '@/store/use-auth-store';
import { useRecurringExpenses, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { RecurringExpenseItem } from '@/features/portal/services/portal.service';
import { toast } from 'sonner';
import { formatMoney, sumBy } from '@/lib/format';

const INTERVALS = [
  { value: 'daily', label: 'Hàng ngày' },
  { value: 'weekly', label: 'Hàng tuần' },
  { value: 'monthly', label: 'Hàng tháng' },
  { value: 'quarterly', label: 'Hàng quý' },
  { value: 'yearly', label: 'Hàng năm' },
];

// Built on demand so the default due date is always "today" in local time.
const createDefaultForm = () => ({
  title: '',
  amount: '',
  interval: 'monthly',
  nextDueDate: format(new Date(), 'yyyy-MM-dd'),
});

export default function RecurringExpensePage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data = [] } = useRecurringExpenses(propertyId);
  const { createRecurringExpense, updateRecurringExpense, deleteRecurringExpense } =
    usePortalMutation(propertyId);

  const [search, setSearch] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [open, setOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RecurringExpenseItem | null>(null);
  const [form, setForm] = useState(createDefaultForm);

  const isItemActive = (item: RecurringExpenseItem) =>
    item.isActive ?? item.status === 'Auto-pay';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter((item) => {
      const active = isItemActive(item);
      const matchesFilter =
        !filterValue ||
        (filterValue === 'active'
          ? active
          : filterValue === 'paused'
            ? !active
            : item.interval === filterValue);
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.interval.toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
  }, [data, search, filterValue]);

  const handleOpenCreate = () => {
    setEditingItem(null);
    setForm(createDefaultForm());
    setOpen(true);
  };

  const handleOpenEdit = (item: RecurringExpenseItem) => {
    setEditingItem(item);
    setForm({
      title: item.title,
      amount: String(item.amount),
      interval: item.interval || 'monthly',
      nextDueDate: format(new Date(item.nextDueDate), 'yyyy-MM-dd'),
    });
    setOpen(true);
  };

  const handleToggleActive = (item: RecurringExpenseItem) => {
    const active = isItemActive(item);
    updateRecurringExpense.mutate({
      id: item.id,
      payload: { propertyId, isActive: !active },
    });
  };

  const handleSubmit = async () => {
    if (!form.title.trim() || !form.amount || !form.interval || !form.nextDueDate) {
      toast.error('Vui lòng nhập đầy đủ thông tin');
      return;
    }
    const amount = Number(form.amount);
    if (Number.isNaN(amount) || amount <= 0) {
      toast.error('Số tiền không hợp lệ');
      return;
    }
    try {
      if (editingItem) {
        await updateRecurringExpense.mutateAsync({
          id: editingItem.id,
          payload: {
            propertyId,
            title: form.title.trim(),
            amount,
            interval: form.interval,
            nextDueDate: form.nextDueDate,
          },
        });
        setOpen(false);
        setEditingItem(null);
      } else {
        await createRecurringExpense.mutateAsync({
          propertyId,
          title: form.title.trim(),
          amount,
          interval: form.interval,
          nextDueDate: form.nextDueDate,
        });
        setOpen(false);
      }
    } catch {
      // toast handled in mutation hook
    }
  };

  const rows = filtered.map((item) => {
    const active = isItemActive(item);
    return [
      item.title,
      INTERVALS.find((i) => i.value === item.interval)?.label || item.interval,
      format(new Date(item.nextDueDate), 'dd/MM/yyyy'),
      `${formatMoney(item.amount)} VND`,
      <Badge
        key={`status-${item.id}`}
        className={
          active
            ? 'bg-emerald-600/20 text-emerald-700'
            : 'bg-gray-200 text-gray-700'
        }
      >
        {active ? 'Tự động' : 'Tạm dừng'}
      </Badge>,
      <div key={`actions-${item.id}`} className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
          onClick={() => handleOpenEdit(item)}
        >
          Sửa
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs border-gray-300 bg-white text-gray-700"
          disabled={updateRecurringExpense.isPending}
          onClick={() => handleToggleActive(item)}
        >
          {active ? 'Tạm dừng' : 'Kích hoạt'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs border-red-200 bg-white text-red-600 hover:bg-red-50"
          disabled={deleteRecurringExpense.isPending}
          onClick={() => deleteRecurringExpense.mutate({ id: item.id, propertyId })}
        >
          Xóa
        </Button>
      </div>,
    ];
  });

  const activeItems = data.filter((item) => isItemActive(item));
  const pausedItems = data.filter((item) => !isItemActive(item));
  const activeRecurringTotal = sumBy(activeItems, (item) => item.amount);

  const insights = useMemo(() => {
    if (data.length === 0) {
      return [
        {
          title: 'Chưa có chi phí định kỳ',
          description: 'Thêm các khoản tiền điện, nước, internet hoặc bảo trì để theo dõi lịch chi.',
          tag: 'Khởi tạo',
        },
      ];
    }
    const sortedByDate = [...activeItems].sort(
      (a, b) => new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime(),
    );
    const nextItem = sortedByDate[0];
    return [
      {
        title: `${activeItems.length} khoản đang tự động chi`,
        description: `Tổng giá trị các khoản đang hoạt động là ${formatMoney(activeRecurringTotal)} VND.`,
        tag: 'Hoạt động',
      },
      {
        title: pausedItems.length > 0 ? `${pausedItems.length} khoản đang tạm dừng` : 'Không có khoản tạm dừng',
        description:
          pausedItems.length > 0
            ? 'Bạn có thể kích hoạt lại bất kỳ lúc nào từ cột Thao tác.'
            : 'Tất cả khoản chi định kỳ đều đang chạy.',
        tag: pausedItems.length > 0 ? 'Tạm dừng' : 'Đầy đủ',
      },
      {
        title: nextItem ? `Kỳ tiếp theo: ${nextItem.title}` : 'Không có kỳ sắp tới',
        description: nextItem
          ? `Đến hạn ngày ${format(new Date(nextItem.nextDueDate), 'dd/MM/yyyy')} (${formatMoney(nextItem.amount)} VND).`
          : 'Đang hiển thị toàn bộ danh sách.',
        tag: 'Lịch hạn',
      },
    ];
  }, [data.length, activeItems, pausedItems.length, activeRecurringTotal]);

  const isSaving = createRecurringExpense.isPending || updateRecurringExpense.isPending;

  return (
    <>
      <WorkspacePage
        title="Chi phí định kỳ"
        description="Quản lý các khoản chi lặp lại và chủ động kiểm soát dòng tiền vận hành."
        searchPlaceholder="Tìm tên khoản chi..."
        searchValue={search}
        onSearchChange={setSearch}
        filterOptions={[
          { label: 'Đang tự động', value: 'active' },
          { label: 'Đang tạm dừng', value: 'paused' },
          { label: 'Chu kỳ: Hàng tháng', value: 'monthly' },
          { label: 'Chu kỳ: Hàng quý', value: 'quarterly' },
          { label: 'Chu kỳ: Hàng năm', value: 'yearly' },
        ]}
        filterValue={filterValue}
        onFilterChange={setFilterValue}
        actions={[
          {
            label: 'Thêm khoản chi',
            loading: createRecurringExpense.isPending,
            onClick: handleOpenCreate,
          },
        ]}
        stats={[
          {
            label: 'Tổng chi định kỳ',
            value: `${formatMoney(activeRecurringTotal)} VND`,
            hint: 'Tổng hợp các khoản đang active',
          },
          {
            label: 'Khoản chi định kỳ',
            value: `${activeItems.length}/${data.length}`,
            hint: 'Đang active / Tổng số khoản',
          },
          {
            label: 'Tỷ lệ tự động',
            value: data.length
              ? `${Math.round((activeItems.length / data.length) * 100)}%`
              : '0%',
            hint: 'Tỷ lệ khoản đang auto-pay',
          },
        ]}
        columns={['Khoản chi', 'Chu kỳ', 'Ngày đến hạn', 'Số tiền', 'Trạng thái', 'Thao tác']}
        rows={rows}
        insightsTitle="Dòng tiền vận hành"
        insights={insights}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-gray-50 border-gray-200 text-gray-900 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-gray-900">
              {editingItem ? 'Cập nhật khoản chi định kỳ' : 'Thêm khoản chi định kỳ'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Tên khoản chi</label>
              <Input
                placeholder="VD: Tiền điện, Bảo trì..."
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Số tiền (VND)</label>
              <Input
                type="number"
                placeholder="VD: 1000000"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Chu kỳ</label>
              <select
                value={form.interval}
                onChange={(e) => setForm({ ...form, interval: e.target.value })}
                className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {INTERVALS.map((i) => (
                  <option key={i.value} value={i.value}>
                    {i.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-500">Ngày đến hạn tiếp theo</label>
              <Input
                type="date"
                value={form.nextDueDate}
                onChange={(e) => setForm({ ...form, nextDueDate: e.target.value })}
                className="bg-white border-gray-200 text-gray-900"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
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
                disabled={isSaving}
              >
                {isSaving ? 'Đang lưu...' : editingItem ? 'Lưu thay đổi' : 'Tạo khoản chi'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
