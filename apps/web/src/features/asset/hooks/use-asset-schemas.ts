'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { assetService } from '../services/asset.service';
import type { CreateAssetSchemaPayload, UpdateAssetSchemaPayload } from '../types';

export function useAssetSchemas(propertyId: string) {
  return useQuery({
    queryKey: ['asset-schemas', propertyId],
    queryFn: () => assetService.getSchemas(propertyId).then((r) => r.data),
    enabled: !!propertyId,
  });
}

export function useAssetSchema(id: string) {
  return useQuery({
    queryKey: ['asset-schema', id],
    queryFn: () => assetService.getSchema(id).then((r) => r.data),
    enabled: !!id,
  });
}

export function useCreateAssetSchema() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateAssetSchemaPayload) =>
      assetService.createSchema(data).then((r) => r.data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['asset-schemas', variables.propertyId] });
    },
  });
}

export function useUpdateAssetSchema(propertyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateAssetSchemaPayload }) =>
      assetService.updateSchema(id, data).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['asset-schemas', propertyId] });
    },
  });
}

export function useDeleteAssetSchema(propertyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => assetService.deleteSchema(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['asset-schemas', propertyId] });
    },
  });
}
