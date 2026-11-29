'use client';
import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuthStore } from '@/store/use-auth-store';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axiosInstance from '@/lib/axios';
import { toast } from 'sonner';
import { Pencil, Trash2 } from 'lucide-react';

const SOURCE_TYPE_LABELS: Record<string, string> = {
    ota: 'OTA',
    agent: 'Đại lý',
    direct: 'Trực tiếp',
};

export default function SourcesPage() {
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || '';
    const queryClient = useQueryClient();
    const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState({ name: '', type: 'direct' });

    const { data: sources = [], isLoading } = useQuery({
        queryKey: ['settings', 'sources', propertyId],
        queryFn: () => axiosInstance.get('/settings/sources', { params: { propertyId } }).then(r => r.data.data || r.data),
        enabled: !!propertyId,
    });

    const saveMutation = useMutation({
        mutationFn: (data: any) =>
            editingId
                ? axiosInstance.patch(`/settings/sources/${editingId}`, data)
                : axiosInstance.post('/settings/sources', { ...data, propertyId }),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'sources'] }); toast.success(dialog === 'create' ? 'Đã tạo nguồn' : 'Đã cập nhật'); setDialog(null); },
        onError: () => toast.error('Thao tác thất bại'),
    });

    const deleteMutation = useMutation({
        mutationFn: (id: string) => axiosInstance.delete(`/settings/sources/${id}`),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'sources'] }); toast.success('Đã xóa'); },
        onError: () => toast.error('Xóa thất bại'),
    });

    return (
        <Card className="bg-gray-50 border-gray-200">
            <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-gray-900 text-base">Nguồn đặt phòng</CardTitle>
                <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => { setForm({ name: '', type: 'direct' }); setEditingId(null); setDialog('create'); }}>+ Thêm nguồn</Button>
            </CardHeader>
            <CardContent>
                {!propertyId ? <p className="text-sm text-gray-400">Chọn khách sạn để xem dữ liệu.</p> : isLoading ? <p className="text-sm text-gray-400">Đang tải...</p> : (
                    <div className="space-y-2">
                        {sources.map((s: any) => (
                            <div key={s.id} className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-100/50 px-4 py-3">
                                <div className="flex items-center gap-3">
                                    <span className="text-sm text-gray-700">{s.name}</span>
                                    <Badge variant="outline" className="border-gray-300 text-gray-500 text-xs">{SOURCE_TYPE_LABELS[s.type] || s.type}</Badge>
                                </div>
                                <div className="flex items-center gap-1">
                                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setForm({ name: s.name, type: s.type }); setEditingId(s.id); setDialog('edit'); }}><Pencil className="h-4 w-4" /></Button>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-red-400" onClick={() => deleteMutation.mutate(s.id)}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                            </div>
                        ))}
                        {sources.length === 0 && <p className="text-sm text-gray-400 text-center py-4">Chưa có nguồn đặt phòng nào.</p>}
                    </div>
                )}
            </CardContent>
            <Dialog open={!!dialog} onOpenChange={() => setDialog(null)}>
                <DialogContent className="max-w-sm">
                    <DialogHeader><DialogTitle>{dialog === 'create' ? 'Thêm nguồn mới' : 'Chỉnh sửa nguồn'}</DialogTitle></DialogHeader>
                    <div className="space-y-3">
                        <Input placeholder="Tên nguồn" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
                        <Select value={form.type} onValueChange={v => setForm(p => ({ ...p, type: v }))}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="direct">Trực tiếp</SelectItem>
                                <SelectItem value="ota">OTA</SelectItem>
                                <SelectItem value="agent">Đại lý</SelectItem>
                            </SelectContent>
                        </Select>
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
