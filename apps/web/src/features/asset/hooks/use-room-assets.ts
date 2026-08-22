'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { assetService } from '../services/asset.service';
import type { CreateRoomAssetPayload, UpdateRoomAssetPayload } from '../types';

export function useRoomAssets(roomId: string) {
  return useQuery({
    queryKey: ['room-assets', roomId],
    queryFn: () => assetService.getRoomAssets({ roomId }).then((r) => r.data),
    enabled: !!roomId,
  });
}

export function useRoomAssetsByProperty(propertyId: string) {
  return useQuery({
    queryKey: ['room-assets', 'property', propertyId],
    queryFn: () => assetService.getRoomAssets({ propertyId }).then((r) => r.data),
    enabled: !!propertyId,
  });
}

export function useCreateRoomAsset(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateRoomAssetPayload) =>
      assetService.createRoomAsset(data).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['room-assets', roomId] });
    },
  });
}

export function useUpdateRoomAsset(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateRoomAssetPayload }) =>
      assetService.updateRoomAsset(id, data).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['room-assets', roomId] });
    },
  });
}

export function useDeleteRoomAsset(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => assetService.deleteRoomAsset(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['room-assets', roomId] });
    },
  });
}

export function useBulkUpsertRoomAssets(roomId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      propertyId,
      assets,
    }: {
      propertyId: string;
      assets: CreateRoomAssetPayload[];
    }) => assetService.bulkUpsertRoomAssets(roomId, propertyId, assets).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['room-assets', roomId] });
    },
  });
}
