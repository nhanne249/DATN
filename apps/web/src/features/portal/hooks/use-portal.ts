import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { portalService } from '../services/portal.service';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/use-auth-store';
import { getErrorMessage } from '@/lib/errors';

export const useMonthlyCalendar = (propertyId: string, year?: number, month?: number) => {
  return useQuery({
    queryKey: ['portal', 'calendar', 'monthly', propertyId, year, month],
    queryFn: () => portalService.getMonthlyCalendar(propertyId, year, month).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useCalendarShares = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'calendar', 'share', propertyId],
    queryFn: () => portalService.getCalendarShares(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useChannelRestrictions = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'restrictions', propertyId],
    queryFn: () => portalService.getChannelRestrictions(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useChannelMessages = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'messages', propertyId],
    queryFn: () => portalService.getChannelMessages(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useMessageTemplates = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'messages', 'templates', propertyId],
    queryFn: () => portalService.getMessageTemplates(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useChannelAllocation = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'allocation', propertyId],
    queryFn: () => portalService.getChannelAllocation(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useChannelReviews = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'reviews', propertyId],
    queryFn: () => portalService.getChannelReviews(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useReviewTemplates = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'reviews', 'templates', propertyId],
    queryFn: () => portalService.getReviewTemplates(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useDynamicPricing = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'dynamic-pricing', propertyId],
    queryFn: () => portalService.getDynamicPricing(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useChannelHistory = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'channel-manager', 'history', propertyId],
    queryFn: () => portalService.getChannelHistory(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useRecurringExpenses = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'finance', 'recurring', propertyId],
    queryFn: () => portalService.getRecurringExpenses(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useEInvoices = (propertyId: string) => {
  return useQuery({
    queryKey: ['portal', 'finance', 'e-invoices', propertyId],
    queryFn: () => portalService.getEInvoices(propertyId).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useAccountSummary = () => {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    // user-scoped: never serve one account's summary to another user
    queryKey: ['portal', 'account', 'summary', userId],
    queryFn: () => portalService.getAccountSummary().then((res) => res.data),
    enabled: !!userId,
  });
};

export const useHelpFaqs = (propertyId?: string) => {
  return useQuery({
    queryKey: ['portal', 'help', 'faqs', propertyId],
    queryFn: () => portalService.getHelpFaqs(propertyId).then((res) => res.data),
  });
};

export const usePortalMutation = (propertyId?: string) => {
  const queryClient = useQueryClient();

  const invalidatePortal = () => queryClient.invalidateQueries({ queryKey: ['portal'] });

  const withSuccess = (message: string) => ({
    onSuccess: () => {
      invalidatePortal();
      toast.success(message);
    },
    onError: (error: unknown) => {
      // shows the server message (e.g. 403 "wrong current password", 429 rate limit)
      toast.error(getErrorMessage(error, 'Thao tác thất bại'));
    },
  });

  const onErrorOnly = {
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Thao tác thất bại'));
    },
  };

  const createCalendarShare = useMutation({
    mutationFn: portalService.createCalendarShare,
    ...withSuccess('Đã tạo link chia sẻ'),
  });

  const revokeCalendarShare = useMutation({
    mutationFn: ({ id, propertyId: pid }: { id: string; propertyId: string }) =>
      portalService.revokeCalendarShare(id, pid),
    ...withSuccess('Đã thu hồi link chia sẻ'),
  });

  const createChannelRestriction = useMutation({
    mutationFn: portalService.createChannelRestriction,
    ...withSuccess('Đã tạo hạn chế kênh'),
  });

  const updateChannelRestriction = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        propertyId: string;
        rule?: string;
        channel?: string;
        scope?: string;
        value?: string;
        status?: string;
      };
    }) => portalService.updateChannelRestriction(id, payload),
    ...withSuccess('Đã cập nhật hạn chế kênh'),
  });

  const bulkApplyRestrictions = useMutation({
    mutationFn: portalService.bulkApplyRestrictions,
    ...withSuccess('Đã áp dụng hàng loạt hạn chế'),
  });

  const deleteChannelRestriction = useMutation({
    mutationFn: ({ id, propertyId: pid }: { id: string; propertyId: string }) =>
      portalService.deleteChannelRestriction(id, pid),
    ...withSuccess('Đã xóa hạn chế kênh'),
  });

  const connectChannel = useMutation({
    mutationFn: portalService.connectChannel,
    ...withSuccess('Đã kết nối kênh mới'),
  });

  const refreshChannel = useMutation({
    mutationFn: ({ id, propertyId: pid }: { id: string; propertyId: string }) =>
      portalService.refreshChannel(id, pid),
    ...withSuccess('Đã làm mới kênh'),
  });

  const assignChannelMessage = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { propertyId: string; assignee: string; note?: string };
    }) => portalService.assignChannelMessage(id, payload),
    ...withSuccess('Đã gán người xử lý tin nhắn'),
  });

  const createMessageTemplate = useMutation({
    mutationFn: portalService.createMessageTemplate,
    ...withSuccess('Đã tạo template tin nhắn'),
  });

  const deleteMessageTemplate = useMutation({
    mutationFn: ({ id, propertyId: pid }: { id: string; propertyId: string }) =>
      portalService.deleteMessageTemplate(id, pid),
    ...withSuccess('Đã xóa template tin nhắn'),
  });

  const recalculateAllocation = useMutation({
    mutationFn: portalService.recalculateAllocation,
    ...withSuccess('Đã tính lại allocation'),
  });

  const upsertAllocationRule = useMutation({
    mutationFn: portalService.upsertAllocationRule,
    ...withSuccess('Đã lưu quy tắc allocation'),
  });

  const exportChannelReviews = useMutation({
    mutationFn: portalService.exportChannelReviews,
    ...withSuccess('Đã xuất báo cáo review'),
  });

  const createReviewTemplate = useMutation({
    mutationFn: portalService.createReviewTemplate,
    ...withSuccess('Đã tạo template review'),
  });

  const deleteReviewTemplate = useMutation({
    mutationFn: ({ id, propertyId: pid }: { id: string; propertyId: string }) =>
      portalService.deleteReviewTemplate(id, pid),
    ...withSuccess('Đã xóa template review'),
  });

  const simulateDynamicPricing = useMutation({
    mutationFn: portalService.simulateDynamicPricing,
    ...withSuccess('Đã chạy simulation giá'),
  });

  const applyDynamicPricing = useMutation({
    mutationFn: portalService.applyDynamicPricing,
    ...withSuccess('Đã áp dụng dynamic pricing'),
  });

  const exportChannelHistory = useMutation({
    mutationFn: portalService.exportChannelHistory,
    ...withSuccess('Đã xuất lịch sử đồng bộ'),
  });

  // Report what actually happened instead of a blanket success toast.
  const resyncChannels = useMutation({
    mutationFn: portalService.resyncChannels,
    ...onErrorOnly,
    onSuccess: (res: any) => {
      invalidatePortal();
      const r = res?.data ?? {};
      const synced = Number(r.synced) || 0;
      const failed = Number(r.failed) || 0;
      const notSupported = Number(r.notSupported) || 0;
      const summary = `Đồng bộ: ${synced} thành công, ${failed} lỗi, ${notSupported} kênh chưa hỗ trợ`;
      if (failed > 0) toast.error(summary);
      else if (synced === 0) toast.info(summary);
      else toast.success(summary);
    },
  });

  const createRecurringExpense = useMutation({
    mutationFn: portalService.createRecurringExpense,
    ...withSuccess('Đã tạo chi phí định kỳ'),
  });

  const updateRecurringExpense = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        propertyId: string;
        title?: string;
        amount?: number;
        interval?: string;
        nextDueDate?: string;
        isActive?: boolean;
      };
    }) => portalService.updateRecurringExpense(id, payload),
    ...withSuccess('Đã cập nhật chi phí định kỳ'),
  });

  const deleteRecurringExpense = useMutation({
    mutationFn: ({ id, propertyId: pid }: { id: string; propertyId: string }) =>
      portalService.deleteRecurringExpense(id, pid),
    ...withSuccess('Đã xóa chi phí định kỳ'),
  });

  const createEInvoice = useMutation({
    mutationFn: portalService.createEInvoice,
    ...withSuccess('Đã tạo hóa đơn điện tử'),
  });

  const updateEInvoice = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        propertyId: string;
        status?: 'Pending sign' | 'Issued' | 'Rejected';
        customerName?: string;
        total?: number;
      };
    }) => portalService.updateEInvoice(id, payload),
    ...withSuccess('Đã cập nhật hóa đơn điện tử'),
  });

  const deleteEInvoice = useMutation({
    mutationFn: ({ id, propertyId: pid }: { id: string; propertyId: string }) =>
      portalService.deleteEInvoice(id, pid),
    ...withSuccess('Đã xóa hóa đơn nháp'),
  });

  const syncEInvoices = useMutation({
    mutationFn: portalService.syncEInvoices,
    ...onErrorOnly,
    onSuccess: (res: any) => {
      invalidatePortal();
      const r = res?.data ?? {};
      const synced = Number(r.synced) || 0;
      const message = typeof r.message === 'string' && r.message
        ? r.message
        : `Đã đồng bộ ${synced} hóa đơn${r.pending ? `, ${r.pending} đang chờ` : ''}`;
      if (synced > 0) toast.success(message);
      else toast.info(message);
    },
  });

  const updateAccountProfile = useMutation({
    mutationFn: portalService.updateAccountProfile,
    ...withSuccess('Đã cập nhật hồ sơ tài khoản'),
  });

  const updateAccountPassword = useMutation({
    mutationFn: portalService.updateAccountPassword,
    ...withSuccess('Đã cập nhật mật khẩu'),
  });

  const logoutAllSessions = useMutation({
    mutationFn: portalService.logoutAllSessions,
    ...withSuccess('Đã đăng xuất tất cả phiên'),
  });

  const trackHelpSearch = useMutation({
    mutationFn: portalService.trackHelpSearch,
    ...withSuccess('Đã ghi nhận tìm kiếm'),
  });

  const trackGuideOpen = useMutation({
    mutationFn: portalService.trackGuideOpen,
    ...withSuccess('Đã mở hướng dẫn nhanh'),
  });

  const exportMonthlyCalendar = useMutation({
    mutationFn: ({
      propertyId: pid,
      year,
      month,
    }: {
      propertyId: string;
      year?: number;
      month?: number;
    }) => portalService.exportMonthlyCalendar(pid, year, month),
    ...withSuccess('Đã xuất dữ liệu lịch tháng'),
  });

  return {
    propertyId,
    createCalendarShare,
    revokeCalendarShare,
    createChannelRestriction,
    updateChannelRestriction,
    bulkApplyRestrictions,
    deleteChannelRestriction,
    connectChannel,
    refreshChannel,
    assignChannelMessage,
    createMessageTemplate,
    deleteMessageTemplate,
    recalculateAllocation,
    upsertAllocationRule,
    exportChannelReviews,
    createReviewTemplate,
    deleteReviewTemplate,
    simulateDynamicPricing,
    applyDynamicPricing,
    exportChannelHistory,
    resyncChannels,
    createRecurringExpense,
    updateRecurringExpense,
    deleteRecurringExpense,
    createEInvoice,
    updateEInvoice,
    deleteEInvoice,
    syncEInvoices,
    updateAccountProfile,
    updateAccountPassword,
    logoutAllSessions,
    trackHelpSearch,
    trackGuideOpen,
    exportMonthlyCalendar,
  };
};
