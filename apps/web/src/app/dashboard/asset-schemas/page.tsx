'use client';

import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  Plus,
  RefreshCw,
  FileEdit,
  Trash,
  MoreHorizontal,
  Layers,
  Tag,
} from 'lucide-react';
import { useAuthStore } from '@/store/use-auth-store';
import {
  useAssetSchemas,
  useCreateAssetSchema,
  useUpdateAssetSchema,
  useDeleteAssetSchema,
} from '@/features/asset/hooks/use-asset-schemas';
import { SchemaDesigner } from '@/features/asset/components/SchemaDesigner';
import type { AssetSchema, AssetAttribute } from '@/features/asset/types';

const TYPE_LABELS: Record<string, string> = {
  text: 'Text',
  number: 'Number',
  textarea: 'Text Area',
  select: 'Select',
};

export default function AssetSchemasPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || '';

  const { data: schemas = [], isLoading, refetch } = useAssetSchemas(propertyId);
  const createMutation = useCreateAssetSchema();
  const updateMutation = useUpdateAssetSchema(propertyId);
  const deleteMutation = useDeleteAssetSchema(propertyId);

  const [designerOpen, setDesignerOpen] = useState(false);
  const [editingSchema, setEditingSchema] = useState<AssetSchema | null>(null);

  const handleSave = (data: {
    name: string;
    description?: string;
    attributes: AssetAttribute[];
  }) => {
    if (editingSchema) {
      updateMutation.mutate(
        { id: editingSchema.id, data: { ...data, propertyId } },
        {
          onSuccess: () => {
            toast.success('Đã cập nhật schema');
            setDesignerOpen(false);
            setEditingSchema(null);
          },
          onError: () => toast.error('Cập nhật thất bại'),
        },
      );
    } else {
      createMutation.mutate(
        { ...data, propertyId },
        {
          onSuccess: () => {
            toast.success('Đã tạo schema mới');
            setDesignerOpen(false);
          },
          onError: () => toast.error('Tạo schema thất bại'),
        },
      );
    }
  };

  const handleDelete = (schema: AssetSchema) => {
    if (!confirm(`Xoá schema "${schema.name}"? Tất cả vật tư phòng liên quan sẽ bị ảnh hưởng.`)) return;
    deleteMutation.mutate(schema.id, {
      onSuccess: () => toast.success('Đã xoá schema'),
      onError: () => toast.error('Xoá thất bại'),
    });
  };

  const openEdit = (schema: AssetSchema) => {
    setEditingSchema(schema);
    setDesignerOpen(true);
  };

  const openCreate = () => {
    setEditingSchema(null);
    setDesignerOpen(true);
  };

  if (!propertyId) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        Vui lòng chọn khách sạn
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Layers className="text-violet-600" size={26} />
            Thiết kế Vật tư
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Tạo và quản lý các schema vật tư cho phòng. Mỗi schema chứa các thuộc tính tùy chỉnh.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => refetch()}>
            <RefreshCw size={16} className="mr-2" /> Làm mới
          </Button>
          <Button onClick={openCreate}>
            <Plus size={16} className="mr-2" /> Thêm schema
          </Button>
        </div>
      </div>

      {/* Schema list */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <RefreshCw className="animate-spin mr-2" size={18} />
          Đang tải...
        </div>
      ) : schemas.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center text-gray-400">
            <Layers size={40} className="mx-auto mb-3 opacity-30" />
            <p>Chưa có schema nào. Bắt đầu bằng cách thêm schema mới.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {schemas.map((schema) => (
            <Card key={schema.id} className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <CardTitle className="text-base">{schema.name}</CardTitle>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => openEdit(schema)}
                    >
                      <FileEdit size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-red-500 hover:text-red-600"
                      onClick={() => handleDelete(schema)}
                    >
                      <Trash size={14} />
                    </Button>
                  </div>
                </div>
                {schema.description && (
                  <p className="text-xs text-gray-500">{schema.description}</p>
                )}
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Thuộc tính ({schema.attributes.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {schema.attributes.map((attr) => (
                      <Badge
                        key={attr.key}
                        variant="outline"
                        className="text-xs"
                      >
                        {attr.label}
                        <span className="ml-1 text-gray-400">
                          ({TYPE_LABELS[attr.type]})
                        </span>
                        {attr.required && (
                          <span className="ml-1 text-red-400">*</span>
                        )}
                      </Badge>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Schema Designer Dialog */}
      <SchemaDesigner
        open={designerOpen}
        onOpenChange={setDesignerOpen}
        schema={editingSchema}
        onSave={handleSave}
        loading={createMutation.isPending || updateMutation.isPending}
      />
    </div>
  );
}
