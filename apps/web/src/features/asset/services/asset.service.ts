import axiosInstance from '@/lib/axios';
import type {
  AssetSchema,
  RoomAsset,
  CreateAssetSchemaPayload,
  UpdateAssetSchemaPayload,
  CreateRoomAssetPayload,
  UpdateRoomAssetPayload,
} from '../types';

export const assetService = {
  // ── Schemas ───────────────────────────────────────────────────────────────

  getSchemas: (propertyId: string) =>
    axiosInstance.get<AssetSchema[]>('/asset-schemas', { params: { propertyId } }),

  getSchema: (id: string) =>
    axiosInstance.get<AssetSchema>(`/asset-schemas/${id}`),

  createSchema: (data: CreateAssetSchemaPayload) =>
    axiosInstance.post<AssetSchema>('/asset-schemas', data),

  updateSchema: (id: string, data: UpdateAssetSchemaPayload) =>
    axiosInstance.patch<AssetSchema>(`/asset-schemas/${id}`, data),

  deleteSchema: (id: string) =>
    axiosInstance.delete(`/asset-schemas/${id}`),

  // ── Room Assets ───────────────────────────────────────────────────────────

  getRoomAssets: (params: { roomId?: string; propertyId?: string }) =>
    axiosInstance.get<RoomAsset[]>('/room-assets', { params }),

  getRoomAsset: (id: string) =>
    axiosInstance.get<RoomAsset>(`/room-assets/${id}`),

  createRoomAsset: (data: CreateRoomAssetPayload) =>
    axiosInstance.post<RoomAsset>('/room-assets', data),

  updateRoomAsset: (id: string, data: UpdateRoomAssetPayload) =>
    axiosInstance.patch<RoomAsset>(`/room-assets/${id}`, data),

  deleteRoomAsset: (id: string) =>
    axiosInstance.delete(`/room-assets/${id}`),

  bulkUpsertRoomAssets: (roomId: string, propertyId: string, assets: CreateRoomAssetPayload[]) =>
    axiosInstance.put<RoomAsset[]>('/room-assets/bulk', { roomId, propertyId, assets }),
};
