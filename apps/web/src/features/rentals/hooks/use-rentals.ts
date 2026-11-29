import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { rentalService } from '../services/rental.service';
import {
  CreateRentalDto,
  UpdateRentalDto,
  CreateVehicleDto,
  UpdateVehicleDto,
} from '../types';
import { toast } from 'sonner';

export const useRentals = (propertyId: string) => {
  return useQuery({
    queryKey: ['rentals', propertyId],
    queryFn: () => rentalService.getRentals(propertyId),
    enabled: !!propertyId,
  });
};

export const useVehicles = (propertyId: string) => {
  return useQuery({
    queryKey: ['vehicles', propertyId],
    queryFn: () => rentalService.getVehicles(propertyId),
    enabled: !!propertyId,
  });
};

export const useRentalMutation = () => {
  const queryClient = useQueryClient();

  const createVehicleMutation = useMutation({
    mutationFn: (dto: CreateVehicleDto) => rentalService.createVehicle(dto),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['vehicles', variables.propertyId] });
      toast.success('Đã thêm xe cho thuê mới');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || 'Lỗi khi thêm xe');
    },
  });

  const updateVehicleMutation = useMutation({
    mutationFn: ({ id, dto, propertyId }: { id: string; dto: UpdateVehicleDto; propertyId?: string }) =>
      rentalService.updateVehicle(id, dto, propertyId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['rentals'] });
      toast.success('Đã cập nhật thông tin xe');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || 'Lỗi khi cập nhật xe');
    },
  });

  const createRentalMutation = useMutation({
    mutationFn: (dto: CreateRentalDto) => rentalService.createRental(dto),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['rentals', variables.propertyId] });
      queryClient.invalidateQueries({ queryKey: ['vehicles', variables.propertyId] });
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      toast.success('Tạo đơn thuê mới thành công');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || 'Lỗi khi tạo đơn thuê');
    },
  });

  const updateRentalMutation = useMutation({
    mutationFn: ({ id, dto, propertyId }: { id: string; dto: UpdateRentalDto; propertyId?: string }) =>
      rentalService.updateRental(id, dto, propertyId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rentals'] });
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      toast.success('Đã cập nhật đơn thuê');
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || 'Lỗi khi cập nhật đơn thuê');
    },
  });

  const recordPickupMutation = useMutation({
    mutationFn: (id: string) => rentalService.recordPickup(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rentals'] });
      toast.success('Đã ghi nhận nhận xe');
    },
    onError: () => {
      toast.error('Lỗi khi ghi nhận nhận xe');
    },
  });

  const recordReturnMutation = useMutation({
    mutationFn: (id: string) => rentalService.recordReturn(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rentals'] });
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      toast.success('Đã ghi nhận trả xe');
    },
    onError: () => {
      toast.error('Lỗi khi ghi nhận trả xe');
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      rentalService.updateStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rentals'] });
      queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      toast.success('Cập nhật trạng thái thành công');
    },
    onError: () => {
      toast.error('Lỗi khi cập nhật trạng thái');
    },
  });

  return {
    createVehicle: createVehicleMutation.mutateAsync,
    updateVehicle: updateVehicleMutation.mutateAsync,
    createRental: createRentalMutation.mutateAsync,
    updateRental: updateRentalMutation.mutateAsync,
    recordPickup: recordPickupMutation.mutateAsync,
    recordReturn: recordReturnMutation.mutateAsync,
    updateStatus: updateStatusMutation.mutateAsync,
    isCreating: createRentalMutation.isPending,
    isUpdating: updateRentalMutation.isPending,
    isSavingVehicle: createVehicleMutation.isPending || updateVehicleMutation.isPending,
  };
};
