'use client';

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Trash, Plus, GripVertical } from 'lucide-react';
import type { AssetSchema, AssetAttribute } from '../types';

interface SchemaDesignerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schema?: AssetSchema | null;
  onSave: (data: {
    name: string;
    description?: string;
    attributes: AssetAttribute[];
  }) => void;
  loading?: boolean;
}

const ATTR_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'textarea', label: 'Text Area' },
  { value: 'select', label: 'Select (Gợi ý)' },
] as const;

/** Derive an attribute key from its label (falls back to a unique key for non-latin labels). */
function keyFromLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || `attr_${Date.now()}`;
}

function createEmptyAttribute(): AssetAttribute {
  return {
    key: `attr_${Date.now()}`,
    label: '',
    type: 'text',
    required: false,
    suggestions: [],
  };
}

export function SchemaDesigner({
  open,
  onOpenChange,
  schema,
  onSave,
  loading,
}: SchemaDesignerProps) {
  const [name, setName] = useState(() => (open && schema ? schema.name : ''));
  const [description, setDescription] = useState(() => (open && schema ? schema.description || '' : ''));
  const [attributes, setAttributes] = useState<AssetAttribute[]>(() =>
    open ? (schema ? [...schema.attributes] : [createEmptyAttribute()]) : [],
  );

  // Re-initialise the form when the dialog opens or the edited schema changes
  // (state adjustment during render rather than setState in an effect).
  const [lastInit, setLastInit] = useState({ open, schema });
  if (lastInit.open !== open || lastInit.schema !== schema) {
    setLastInit({ open, schema });
    if (open) {
      setName(schema ? schema.name : '');
      setDescription(schema ? schema.description || '' : '');
      setAttributes(schema ? [...schema.attributes] : [createEmptyAttribute()]);
    }
  }

  const addAttribute = () => {
    setAttributes([...attributes, createEmptyAttribute()]);
  };

  const removeAttribute = (index: number) => {
    setAttributes(attributes.filter((_, i) => i !== index));
  };

  const updateAttribute = (
    index: number,
    field: keyof AssetAttribute,
    value: any,
  ) => {
    const updated = [...attributes];
    updated[index] = { ...updated[index], [field]: value };
    // Auto-generate key from label
    if (field === 'label') {
      updated[index].key = keyFromLabel(String(value));
    }
    setAttributes(updated);
  };

  const updateSuggestions = (index: number, suggestionsStr: string) => {
    const suggestions = suggestionsStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    updateAttribute(index, 'suggestions', suggestions);
  };

  const handleSave = () => {
    if (!name.trim()) return;
    onSave({ name: name.trim(), description: description.trim() || undefined, attributes });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {schema ? 'Chỉnh sửa Schema' : 'Thêm Schema mới'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Schema info */}
          <div className="space-y-3">
            <div>
              <label className="text-sm font-medium">Tên schema *</label>
              <Input
                className="mt-1"
                placeholder="VD: Đồ điện tử, Đồ nội thất..."
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Mô tả</label>
              <Input
                className="mt-1"
                placeholder="Mô tả ngắn về nhóm vật tư này"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          {/* Attributes */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="text-sm font-semibold text-gray-700">
                Thuộc tính ({attributes.length})
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addAttribute}
              >
                <Plus size={14} className="mr-1" /> Thêm thuộc tính
              </Button>
            </div>

            <div className="space-y-3">
              {attributes.map((attr, index) => (
                <div
                  key={attr.key}
                  className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <GripVertical size={14} className="text-gray-400" />
                    <span className="text-xs font-medium text-gray-500">
                      #{index + 1}
                    </span>
                    <div className="flex-1" />
                    <label className="flex items-center gap-1.5 text-xs text-gray-500">
                      <input
                        type="checkbox"
                        checked={attr.required}
                        onChange={(e) =>
                          updateAttribute(index, 'required', e.target.checked)
                        }
                        className="rounded"
                      />
                      Bắt buộc
                    </label>
                    {attributes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeAttribute(index)}
                        className="text-gray-400 hover:text-red-500 transition-colors"
                      >
                        <Trash size={14} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-gray-500">Tên thuộc tính</label>
                      <Input
                        className="mt-1"
                        placeholder="VD: Thương hiệu"
                        value={attr.label}
                        onChange={(e) =>
                          updateAttribute(index, 'label', e.target.value)
                        }
                      />
                    </div>
                    <div>
                      <label className="text-xs text-gray-500">Loại dữ liệu</label>
                      <select
                        className="mt-1 w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm"
                        value={attr.type}
                        onChange={(e) =>
                          updateAttribute(index, 'type', e.target.value)
                        }
                      >
                        {ATTR_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {attr.type === 'select' && (
                    <div>
                      <label className="text-xs text-gray-500">
                        Giá trị gợi ý (phân tách bằng dấu phẩy)
                      </label>
                      <Input
                        className="mt-1"
                        placeholder="VD: Samsung, LG, Panasonic"
                        value={attr.suggestions.join(', ')}
                        onChange={(e) =>
                          updateSuggestions(index, e.target.value)
                        }
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Huỷ
          </Button>
          <Button onClick={handleSave} disabled={loading || !name.trim()}>
            {loading ? 'Đang lưu...' : 'Lưu'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
