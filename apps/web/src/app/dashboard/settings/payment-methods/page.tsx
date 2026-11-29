'use client';
import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAuthStore } from '@/store/use-auth-store';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axiosInstance from '@/lib/axios';
import { toast } from 'sonner';
import { Pencil, Trash2 } from 'lucide-react';

export default function PaymentMethodsPage() {
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || '';
    const queryClient = useQueryClient();
    const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [name, setName] = useState('');
    const [isActive, setIsActive] = useState(true);

    const { data: methods = [], isLoading } = useQuery({
        queryKey: ['settings', 'payment-methods', propertyId],
        queryFn: () => axiosInstance.get('/settings/payment-methods', { params: { propertyId } }).then(r => r.data.data || r.data),
        enabled: !!propertyId,
    });

    const saveMutation = useMutation({
        mutationFn: (data: { name: string; isActive: boolean }) =>
            editingId
                ? axiosInstance.patch(`/settings/payment-methods/${editingId}`, data)
                : axiosInstance.post('/settings/payment-methods', { ...data, propertyId }),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'payment-methods'] }); toast.success(dialog === 'create' ? 'Đã tạo phương thức' : 'Đã cập nhật'); setDialog(null); },
        onError: () => toast.error('Thao tác thất bại'),
    });

    const deleteMutation = useMutation({
        mutationFn: (id: string) => axiosInstance.delete(`/settings/payment-methods/${id}`),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'payment-methods'] }); toast.success('Đã xóa'); },
        onError: () => toast.error('Xóa thất bại'),
    });

    return (
        <Card className="bg-gray-50 border-gray-200">
            <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-gray-900 text-base">Phương thức thanh toán</CardTitle>
                <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => { setName(''); setIsActive(true); setEditingId(null); setDialog('create'); }}>+ Thêm phương thức</Button>
            </CardHeader>
            <CardContent>
                {!propertyId ? <p className="text-sm text-gray-400">Chọn khách sạn để xem dữ liệu.</p> : isLoading ? <p className="text-sm text-gray-400">Đang tải...</p> : (
                    <div className="space-y-2">
                        {methods.map((m: any) => (
                            <div key={m.id} className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-100/50 px-4 py-3">
                                <span className="text-sm text-gray-700">{m.name}</span>
                                <div className="flex items-center gap-1">
                                    <span className={`text-xs mr-2 ${m.isActive ? 'text-emerald-500' : 'text-gray-400'}`}>{m.isActive ? 'Hoạt động' : 'Tạm tắt'}</span>
                                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setName(m.name); setIsActive(m.isActive ?? true); setEditingId(m.id); setDialog('edit'); }}><Pencil className="h-4 w-4" /></Button>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-red-400" onClick={() => deleteMutation.mutate(m.id)}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                            </div>
                        ))}
                        {methods.length === 0 && <p className="text-sm text-gray-400 text-center py-4">Chưa có phương thức thanh toán nào.</p>}
                    </div>
                )}
            </CardContent>
            <Dialog open={!!dialog} onOpenChange={() => setDialog(null)}>
                <DialogContent className="max-w-sm">
                    <DialogHeader><DialogTitle>{dialog === 'create' ? 'Thêm phương thức mới' : 'Chỉnh sửa phương thức'}</DialogTitle></DialogHeader>
                    <div className="space-y-4">
                        <Input placeholder="Tên phương thức" value={name} onChange={e => setName(e.target.value)} />
                        <div className="flex items-center justify-between">
                            <Label htmlFor="payment-method-active">Hoạt động</Label>
                            <Switch id="payment-method-active" checked={isActive} onCheckedChange={setIsActive} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialog(null)}>Hủy</Button>
                        <Button onClick={() => saveMutation.mutate({ name, isActive })} disabled={!name || saveMutation.isPending}>Lưu</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}
