'use client';

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AssetSchema, AssetAttribute, RoomAsset } from '../types';

interface RoomAssetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schemas: AssetSchema[];
  editingAsset?: RoomAsset | null;
  onSave: (data: {
    schemaId: string;
    name: string;
    quantity: number;
    imageUrl?: string;
    attributeValues: Record<string, any>;
  }) => void;
  loading?: boolean;
}

export function RoomAssetDialog({
  open,
  onOpenChange,
  schemas,
  editingAsset,
  onSave,
  loading,
}: RoomAssetDialogProps) {
  const [schemaId, setSchemaId] = useState('');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [imageUrl, setImageUrl] = useState('');
  const [attributeValues, setAttributeValue] = useState<Record<string, any>>({});

  const selectedSchema = schemas.find((s) => s.id === schemaId);

  useEffect(() => {
    if (open) {
      if (editingAsset) {
        setSchemaId(editingAsset.schemaId);
        setName(editingAsset.name);
        setQuantity(String(editingAsset.quantity));
        setImageUrl(editingAsset.imageUrl || '');
        setAttributeValue({ ...editingAsset.attributeValues });
      } else {
        setSchemaId(schemas[0]?.id || '');
        setName('');
        setQuantity('1');
        setImageUrl('');
        setAttributeValue({});
      }
    }
  }, [open, editingAsset, schemas]);

  const updateAttrValue = (key: string, value: any) => {
    setAttributeValue((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = () => {
    if (!schemaId || !name.trim()) return;
    onSave({
      schemaId,
      name: name.trim(),
      quantity: Number(quantity) || 1,
      imageUrl: imageUrl.trim() || undefined,
      attributeValues,
    });
  };

  // Auto-fill attribute values from suggestions when schema changes
  const handleSchemaChange = (newSchemaId: string) => {
    setSchemaId(newSchemaId);
    const schema = schemas.find((s) => s.id === newSchemaId);
    if (schema && !editingAsset) {
      const defaults: Record<string, any> = {};
      for (const attr of schema.attributes) {
        if (attr.type === 'number') {
          defaults[attr.key] = attr.suggestions[0] ? Number(attr.suggestions[0]) : 0;
        } else {
          defaults[attr.key] = attr.suggestions[0] || '';
        }
      }
      setAttributeValue(defaults);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingAsset ? 'Chỉnh sửa vật tư' : 'Thêm vật tư vào phòng'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Schema selection */}
          <div>
            <label className="text-sm font-medium">Loại vật tư (Schema) *</label>
            <select
              className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm"
              value={schemaId}
              onChange={(e) => handleSchemaChange(e.target.value)}
            >
              <option value="">-- Chọn loại vật tư --</option>
              {schemas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* Name */}
          <div>
            <label className="text-sm font-medium">Tên vật tư *</label>
            <Input
              className="mt-1"
              placeholder="VD: Tivi Samsung 55 inch"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {/* Quantity + Image */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">Số lượng</label>
              <Input
                className="mt-1"
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Ảnh (URL)</label>
              <Input
                className="mt-1"
                placeholder="https://..."
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </div>
          </div>

          {/* Dynamic attributes from schema */}
          {selectedSchema && selectedSchema.attributes.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-gray-700 border-b pb-1">
                Thuộc tính từ schema "{selectedSchema.name}"
              </p>
              {selectedSchema.attributes.map((attr) => (
                <div key={attr.key}>
                  <label className="text-sm font-medium">
                    {attr.label}
                    {attr.required && <span className="text-red-500 ml-1">*</span>}
                  </label>
                  {attr.type === 'select' ? (
                    <select
                      className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm"
                      value={attributeValues[attr.key] || ''}
                      onChange={(e) =>
                        updateAttrValue(attr.key, e.target.value)
                      }
                    >
                      <option value="">-- Chọn --</option>
                      {attr.suggestions.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  ) : attr.type === 'textarea' ? (
                    <textarea
                      className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm resize-none"
                      rows={2}
                      value={attributeValues[attr.key] || ''}
                      onChange={(e) =>
                        updateAttrValue(attr.key, e.target.value)
                      }
                    />
                  ) : (
                    <Input
                      className="mt-1"
                      type={attr.type === 'number' ? 'number' : 'text'}
                      value={attributeValues[attr.key] || ''}
                      onChange={(e) =>
                        updateAttrValue(
                          attr.key,
                          attr.type === 'number' ? Number(e.target.value) : e.target.value,
                        )
                      }
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Huỷ
          </Button>
          <Button
            onClick={handleSave}
            disabled={loading || !schemaId || !name.trim()}
          >
            {loading ? 'Đang lưu...' : 'Lưu'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
