'use client';
import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAuthStore } from '@/store/use-auth-store';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axiosInstance from '@/lib/axios';
import { toast } from 'sonner';
import { Pencil, Trash2 } from 'lucide-react';

const COLORS = ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#F97316'];

export default function LabelsPage() {
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || '';
    const queryClient = useQueryClient();
    const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState({ name: '', color: '#3B82F6' });

    const { data: labels = [], isLoading } = useQuery({
        queryKey: ['settings', 'labels', propertyId],
        queryFn: () => axiosInstance.get('/settings/labels', { params: { propertyId } }).then(r => r.data.data || r.data),
        enabled: !!propertyId,
    });

    const saveMutation = useMutation({
        mutationFn: (data: any) =>
            editingId
                ? axiosInstance.patch(`/settings/labels/${editingId}`, data)
                : axiosInstance.post('/settings/labels', { ...data, propertyId }),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'labels'] }); toast.success(dialog === 'create' ? 'Đã tạo nhãn' : 'Đã cập nhật'); setDialog(null); },
        onError: () => toast.error('Thao tác thất bại'),
    });

    const deleteMutation = useMutation({
        mutationFn: (id: string) => axiosInstance.delete(`/settings/labels/${id}`),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'labels'] }); toast.success('Đã xóa'); },
        onError: () => toast.error('Xóa thất bại'),
    });

    return (
        <Card className="bg-gray-50 border-gray-200">
            <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-gray-900 text-base">Quản lý nhãn</CardTitle>
                <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => { setForm({ name: '', color: '#3B82F6' }); setEditingId(null); setDialog('create'); }}>+ Tạo nhãn</Button>
            </CardHeader>
            <CardContent>
                {!propertyId ? <p className="text-sm text-gray-400">Chọn khách sạn để xem dữ liệu.</p> : isLoading ? <p className="text-sm text-gray-400">Đang tải...</p> : (
                    <div className="flex flex-wrap gap-3">
                        {labels.map((l: any) => (
                            <Badge key={l.id} style={{ backgroundColor: l.color + '20', color: l.color, borderColor: l.color + '40' }} variant="outline" className="px-4 py-2 text-sm cursor-pointer hover:opacity-80 group">
                                {l.name}
                                <button className="ml-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={() => { setForm({ name: l.name, color: l.color }); setEditingId(l.id); setDialog('edit'); }}><Pencil className="h-3 w-3 inline" /></button>
                                <button className="ml-1 opacity-0 group-hover:opacity-100 transition-opacity text-red-400" onClick={() => deleteMutation.mutate(l.id)}><Trash2 className="h-3 w-3 inline" /></button>
                            </Badge>
                        ))}
                        {labels.length === 0 && <p className="text-sm text-gray-400 text-center py-4 w-full">Chưa có nhãn nào.</p>}
                    </div>
                )}
            </CardContent>
            <Dialog open={!!dialog} onOpenChange={() => setDialog(null)}>
                <DialogContent className="max-w-sm">
                    <DialogHeader><DialogTitle>{dialog === 'create' ? 'Tạo nhãn mới' : 'Chỉnh sửa nhãn'}</DialogTitle></DialogHeader>
                    <div className="space-y-3">
                        <Input placeholder="Tên nhãn" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
                        <div className="flex flex-wrap gap-2">
                            {COLORS.map(c => (
                                <button key={c} className={`w-7 h-7 rounded-full border-2 transition-all ${form.color === c ? 'border-gray-900 scale-110' : 'border-transparent'}`} style={{ backgroundColor: c }} onClick={() => setForm(p => ({ ...p, color: c }))} />
                            ))}
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialog(null)}>Hủy</Button>
                        <Button onClick={() => saveMutation.mutate(form)} disabled={!form.name || saveMutation.isPending}>Lưu</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}
