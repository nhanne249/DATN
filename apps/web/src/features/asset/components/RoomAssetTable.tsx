'use client';

import React, { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import {
  Plus,
  RefreshCw,
  FileEdit,
  Trash,
  Search,
  Package,
  MoreHorizontal,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  useRoomAssets,
  useCreateRoomAsset,
  useUpdateRoomAsset,
  useDeleteRoomAsset,
} from '../hooks/use-room-assets';
import { useAssetSchemas } from '../hooks/use-asset-schemas';
import { RoomAssetDialog } from './RoomAssetDialog';
import type { RoomAsset } from '../types';

interface RoomAssetTableProps {
  roomId: string;
  propertyId: string;
}

export function RoomAssetTable({ roomId, propertyId }: RoomAssetTableProps) {
  const { data: assets = [], isLoading, refetch } = useRoomAssets(roomId);
  const { data: schemas = [] } = useAssetSchemas(propertyId);
  const createMutation = useCreateRoomAsset(roomId);
  const updateMutation = useUpdateRoomAsset(roomId);
  const deleteMutation = useDeleteRoomAsset(roomId);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<RoomAsset | null>(null);
  const [search, setSearch] = useState('');

  const handleSave = (data: {
    schemaId: string;
    name: string;
    quantity: number;
    imageUrl?: string;
    attributeValues: Record<string, any>;
  }) => {
    if (editingAsset) {
      updateMutation.mutate(
        { id: editingAsset.id, data: { ...data, propertyId, roomId } },
        {
          onSuccess: () => {
            toast.success('Đã cập nhật vật tư');
            setDialogOpen(false);
            setEditingAsset(null);
          },
          onError: () => toast.error('Cập nhật thất bại'),
        },
      );
    } else {
      createMutation.mutate(
        { ...data, propertyId, roomId },
        {
          onSuccess: () => {
            toast.success('Đã thêm vật tư');
            setDialogOpen(false);
          },
          onError: () => toast.error('Thêm vật tư thất bại'),
        },
      );
    }
  };

  const handleDelete = (asset: RoomAsset) => {
    if (!confirm(`Xoá vật tư "${asset.name}"?`)) return;
    deleteMutation.mutate(asset.id, {
      onSuccess: () => toast.success('Đã xoá vật tư'),
      onError: () => toast.error('Xoá thất bại'),
    });
  };

  const openEdit = (asset: RoomAsset) => {
    setEditingAsset(asset);
    setDialogOpen(true);
  };

  const openCreate = () => {
    setEditingAsset(null);
    setDialogOpen(true);
  };

  const filtered = assets.filter((a) =>
    a.name.toLowerCase().includes(search.toLowerCase()),
  );

  // Group by schema
  const grouped = filtered.reduce<Record<string, RoomAsset[]>>((acc, asset) => {
    const schemaName = asset.schema?.name || 'Chưa phân loại';
    if (!acc[schemaName]) acc[schemaName] = [];
    acc[schemaName].push(asset);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <Input
              placeholder="Tìm vật tư..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button variant="ghost" size="icon" onClick={() => refetch()}>
            <RefreshCw size={16} />
          </Button>
        </div>
        <Button onClick={openCreate} size="sm">
          <Plus size={14} className="mr-1" /> Thêm vật tư
        </Button>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12 text-gray-400">
          <RefreshCw className="animate-spin mr-2" size={16} />
          Đang tải...
        </div>
      ) : assets.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-gray-400">
            <Package size={32} className="mx-auto mb-2 opacity-30" />
            <p className="text-sm">Chưa có vật tư nào trong phòng này</p>
            <p className="text-xs mt-1">Nhấn "Thêm vật tư" để bắt đầu</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {Object.entries(grouped).map(([schemaName, items]) => (
            <Card key={schemaName}>
              <div className="px-4 py-2.5 border-b bg-gray-50 rounded-t-xl">
                <h4 className="text-sm font-semibold text-gray-700">
                  {schemaName} ({items.length})
                </h4>
              </div>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-gray-500">
                        <th className="px-4 py-2.5 font-medium">Tên vật tư</th>
                        <th className="px-4 py-2.5 font-medium">SL</th>
                        <th className="px-4 py-2.5 font-medium">Thuộc tính</th>
                        <th className="px-4 py-2.5 font-medium w-16"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {items.map((asset) => (
                        <tr key={asset.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 font-medium">{asset.name}</td>
                          <td className="px-4 py-3">
                            <Badge variant="outline">{asset.quantity}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
                              {Object.entries(asset.attributeValues).map(
                                ([key, value]) => {
                                  const attr = asset.schema?.attributes?.find(
                                    (a) => a.key === key,
                                  );
                                  return (
                                    <Badge
                                      key={key}
                                      variant="secondary"
                                      className="text-xs"
                                    >
                                      {attr?.label || key}: {String(value)}
                                    </Badge>
                                  );
                                },
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                >
                                  <MoreHorizontal size={14} />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => openEdit(asset)}>
                                  <FileEdit size={14} className="mr-2" /> Sửa
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-red-600"
                                  onClick={() => handleDelete(asset)}
                                >
                                  <Trash size={14} className="mr-2" /> Xoá
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Dialog */}
      <RoomAssetDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        schemas={schemas}
        editingAsset={editingAsset}
        onSave={handleSave}
        loading={createMutation.isPending || updateMutation.isPending}
      />
    </div>
  );
}
