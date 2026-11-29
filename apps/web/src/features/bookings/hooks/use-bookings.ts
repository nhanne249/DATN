import { useQuery, useMutation, useQueryClient, QueryClient } from '@tanstack/react-query';
import { bookingService, CreatePaymentDto, CreateServiceUsageDto, UpdateBookingDto } from '../services/booking.service';
import { useAuthStore } from '@/store/use-auth-store';
import { getErrorMessage } from '@/lib/errors';
import { toast } from 'sonner';

export interface BookingRangeParams {
  /** 'yyyy-MM-dd' — interpreted server-side as the whole Vietnam calendar day */
  startDate?: string;
  /** 'yyyy-MM-dd' — interpreted server-side as the whole Vietnam calendar day */
  endDate?: string;
}

/**
 * Invalidate every query that shows booking-derived data (lists, detail,
 * calendar, room status, finance and dashboard figures).
 */
export const invalidateBookingQueries = (queryClient: QueryClient, bookingId?: string) => {
  queryClient.invalidateQueries({ queryKey: ['bookings'] });
  queryClient.invalidateQueries({ queryKey: bookingId ? ['booking', bookingId] : ['booking'] });
  queryClient.invalidateQueries({ queryKey: ['booking-minibar'] });
  queryClient.invalidateQueries({ queryKey: ['rooms'] });
  queryClient.invalidateQueries({ queryKey: ['roomTypes'] });
  queryClient.invalidateQueries({ queryKey: ['portal', 'calendar'] });
  queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
  queryClient.invalidateQueries({ queryKey: ['finance'] });
  queryClient.invalidateQueries({ queryKey: ['payments'] });
};

export const useBookings = (propertyId: string, params?: BookingRangeParams) => {
  return useQuery({
    queryKey: ['bookings', propertyId, params],
    queryFn: () => bookingService.getBookings(propertyId, params).then((res) => res.data),
    enabled: !!propertyId,
  });
};

export const useBooking = (id: string) => {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: ['booking', id, userId],
    queryFn: () => bookingService.getBooking(id).then((res) => res.data),
    enabled: !!id,
    // The bill also moves when minibar / laundry / rental charges are recorded on other
    // screens (they don't invalidate booking queries): always revalidate when it is opened.
    staleTime: 0,
  });
};

export const useBookingMutation = () => {
  const queryClient = useQueryClient();

  const createMutation = useMutation({
    mutationFn: (data: any) => bookingService.createBooking(data),
    onSuccess: () => {
      invalidateBookingQueries(queryClient);
      toast.success('Tạo đặt phòng thành công');
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Không thể tạo đặt phòng'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateBookingDto; successMessage?: string }) =>
      bookingService.updateBooking(id, data),
    onSuccess: (_, variables) => {
      invalidateBookingQueries(queryClient, variables.id);
      toast.success(variables.successMessage || 'Cập nhật đặt phòng thành công');
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Không thể cập nhật đặt phòng'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => bookingService.deleteBooking(id),
    onSuccess: () => {
      invalidateBookingQueries(queryClient);
      toast.success('Xóa đặt phòng thành công');
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Không thể xóa đặt phòng'));
    },
  });

  const addPaymentMutation = useMutation({
    mutationFn: ({ bookingId, data }: { bookingId: string; data: CreatePaymentDto }) =>
      bookingService.addPayment(bookingId, data),
    onSuccess: (_, variables) => {
      invalidateBookingQueries(queryClient, variables.bookingId);
      toast.success('Ghi nhận thanh toán thành công');
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Không thể ghi nhận thanh toán'));
    },
  });

  const addServiceUsageMutation = useMutation({
    mutationFn: ({ bookingId, data }: { bookingId: string; data: CreateServiceUsageDto }) =>
      bookingService.addServiceUsage(bookingId, data),
    onSuccess: (_, variables) => {
      invalidateBookingQueries(queryClient, variables.bookingId);
      toast.success('Ghi nhận dịch vụ thành công');
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Không thể ghi nhận dịch vụ'));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      bookingService.cancelBooking(id, reason),
    onSuccess: (_, variables) => {
      invalidateBookingQueries(queryClient, variables.id);
      toast.success('Đã hủy đặt phòng');
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Không thể hủy đặt phòng'));
    },
  });

  const createTaskMutation = useMutation({
    mutationFn: (data: any) => bookingService.createTask(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Tạo nhiệm vụ thành công');
    },
    onError: (error: unknown) => {
      toast.error(getErrorMessage(error, 'Không thể tạo nhiệm vụ'));
    },
  });

  return {
    createBooking: createMutation.mutateAsync,
    updateBooking: updateMutation.mutateAsync,
    deleteBooking: deleteMutation.mutateAsync,
    addPayment: addPaymentMutation.mutateAsync,
    addServiceUsage: addServiceUsageMutation.mutateAsync,
    cancelBooking: cancelMutation.mutateAsync,
    createTask: createTaskMutation.mutateAsync,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
    isAddingPayment: addPaymentMutation.isPending,
    isCancelling: cancelMutation.isPending,
  };
};
