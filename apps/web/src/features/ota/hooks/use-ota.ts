import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { otaService } from '../services/ota.service';
import { CreateOtaChannelDto, UpdateOtaChannelDto, CreateOtaMappingDto } from '../types';
import { toast } from 'sonner';

export const useOtaChannels = (propertyId: string) => {
  return useQuery({
    queryKey: ['ota-channels', propertyId],
    queryFn: () => otaService.getChannels(propertyId),
    enabled: !!propertyId,
  });
};

export const useOtaChannel = (id: string) => {
  return useQuery({
    queryKey: ['ota-channel', id],
    queryFn: () => otaService.getChannel(id),
    enabled: !!id,
  });
};

export const useOtaLogs = (channelId: string) => {
  return useQuery({
    queryKey: ['ota-logs', channelId],
    queryFn: () => otaService.getSyncLogs(channelId),
    enabled: !!channelId,
  });
};

export const useOtaMutation = () => {
  const queryClient = useQueryClient();

  const createChannel = useMutation({
    mutationFn: (dto: CreateOtaChannelDto) => otaService.createChannel(dto),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['ota-channels', variables.propertyId] });
      toast.success('Đã thêm kênh OTA thành công');
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể thêm kênh OTA');
    },
  });

  const updateChannel = useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateOtaChannelDto; propertyId: string }) =>
      otaService.updateChannel(id, dto),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['ota-channels', variables.propertyId] });
      queryClient.invalidateQueries({ queryKey: ['ota-channel', variables.id] });
      toast.success('Đã cập nhật kênh OTA');
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể cập nhật kênh OTA');
    },
  });

  const deleteChannel = useMutation({
    mutationFn: ({ id }: { id: string; propertyId: string }) => otaService.deleteChannel(id),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['ota-channels', variables.propertyId] });
      toast.success('Đã xóa kênh OTA');
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể xóa kênh OTA');
    },
  });

  const createMapping = useMutation({
    mutationFn: (dto: CreateOtaMappingDto) => otaService.createMapping(dto),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['ota-channel', variables.channelId] });
      queryClient.invalidateQueries({ queryKey: ['ota-channels'] });
      toast.success('Đã tạo liên kết phòng thành công');
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể tạo liên kết');
    },
  });

  const deleteMapping = useMutation({
    mutationFn: ({ id }: { id: string; channelId: string }) => otaService.deleteMapping(id),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['ota-channel', variables.channelId] });
      queryClient.invalidateQueries({ queryKey: ['ota-channels'] });
      toast.success('Đã xóa liên kết phòng');
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể xóa liên kết');
    },
  });

  const refreshChannel = useMutation({
    mutationFn: (id: string) => otaService.refreshChannel(id),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['ota-channels'] });
      queryClient.invalidateQueries({ queryKey: ['ota-logs', id] });
      toast.success('Đã làm mới trạng thái kênh');
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể làm mới kênh');
    },
  });

  const pushARI = useMutation({
    mutationFn: ({ channelId, body }: { channelId: string; body?: Record<string, string> }) =>
      otaService.pushARI(channelId, body),
    onSuccess: (data, { channelId }) => {
      queryClient.invalidateQueries({ queryKey: ['ota-logs', channelId] });
      if (!data.success) {
        // Channex answers validation problems with HTTP 200 + meta.warnings
        const rejected =
          (data.availability?.warnings?.length ?? 0) + (data.rates?.warnings?.length ?? 0);
        toast.error(
          `Channex từ chối ${rejected} giá trị khi đồng bộ — xem Lịch sử đồng bộ để biết chi tiết`,
        );
        return;
      }
      toast.success(
        data.rates?.pushed
          ? 'Đã đẩy tình trạng phòng & giá lên Channex thành công'
          : 'Đã đẩy tình trạng phòng lên Channex (chưa đẩy giá: mapping chưa có Rate Plan ID)',
      );
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể push ARI lên Channex');
    },
  });

  const pullReservations = useMutation({
    mutationFn: (channelId: string) => otaService.pullReservations(channelId),
    onSuccess: (data, channelId) => {
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      queryClient.invalidateQueries({ queryKey: ['ota-logs', channelId] });
      queryClient.invalidateQueries({ queryKey: ['ota-channels'] });
      const summary = `${data.created} mới, ${data.updated} cập nhật, ${data.ignored} bỏ qua`;
      if (!data.success) {
        toast.error(`Không nhập được đơn nào: ${data.failed}/${data.total} đơn lỗi — xem Lịch sử đồng bộ`);
      } else if (data.failed > 0) {
        toast.warning(`Đồng bộ xong: ${summary}, ${data.failed} lỗi — xem Lịch sử đồng bộ`);
      } else {
        toast.success(`Đồng bộ xong: ${summary}`);
      }
    },
    onError: (error: any) => {
      toast.error(error.message || 'Không thể pull reservations từ Channex');
    },
  });

  return {
    createChannel,
    updateChannel,
    deleteChannel,
    createMapping,
    deleteMapping,
    refreshChannel,
    pushARI,
    pullReservations,
  };
};
