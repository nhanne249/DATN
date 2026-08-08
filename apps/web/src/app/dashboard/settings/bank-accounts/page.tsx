'use client';

import React, { useState } from 'react';
import { Landmark, Plus, Trash2, Edit, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuthStore } from '@/store/use-auth-store';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axiosInstance from '@/lib/axios';
import { toast } from 'sonner';

const emptyForm = { bankName: '', accountNumber: '', accountName: '', branch: '', isDefault: false };

export default function BankAccountsPage() {
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || '';
    const queryClient = useQueryClient();
    const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState(emptyForm);

    const { data: banks = [], isLoading } = useQuery({
        queryKey: ['settings', 'bank-accounts', propertyId],
        queryFn: () => axiosInstance.get('/settings/bank-accounts', { params: { propertyId } }).then(r => r.data.data || r.data),
        enabled: !!propertyId,
    });

    const saveMutation = useMutation({
        mutationFn: (data: any) =>
            editingId
                ? axiosInstance.patch(`/settings/bank-accounts/${editingId}`, data)
                : axiosInstance.post('/settings/bank-accounts', { ...data, propertyId }),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'bank-accounts'] }); toast.success(dialog === 'create' ? 'Đã thêm tài khoản' : 'Đã cập nhật'); setDialog(null); },
        onError: () => toast.error('Thao tác thất bại'),
    });

    const deleteMutation = useMutation({
        mutationFn: (id: string) => axiosInstance.delete(`/settings/bank-accounts/${id}`),
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['settings', 'bank-accounts'] }); toast.success('Đã xóa'); },
        onError: () => toast.error('Xóa thất bại'),
    });

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                        <Landmark className="h-6 w-6 text-emerald-500" />
                        Tài khoản nhận thanh toán
                    </h3>
                    <p className="text-sm text-gray-500 mt-1">Cấu hình số tài khoản để in lên Thu/Chi, Hóa đơn và Mã QR thanh toán.</p>
                </div>
                <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => { setForm(emptyForm); setEditingId(null); setDialog('create'); }}>
                    <Plus className="w-4 h-4 mr-2" /> Thêm Số Tài Khoản
                </Button>
            </div>

            {!propertyId ? <p className="text-sm text-gray-400">Chọn khách sạn để xem dữ liệu.</p> : isLoading ? <p className="text-sm text-gray-400">Đang tải...</p> : (
                <Card className="bg-gray-50 border-gray-200 overflow-hidden">
                    <Table>
                        <TableHeader className="bg-gray-50/80 border-b border-gray-200">
                            <TableRow className="hover:bg-transparent border-gray-200">
                                <TableHead className="text-gray-500 font-medium py-4">Ngân hàng / Ví</TableHead>
                                <TableHead className="text-gray-500 font-medium py-4">Chủ tài khoản</TableHead>
                                <TableHead className="text-gray-500 font-medium py-4">Số tài khoản</TableHead>
                                <TableHead className="text-gray-500 font-medium py-4">Chi nhánh</TableHead>
                                <TableHead className="text-gray-500 font-medium py-4 text-center">Mặc định</TableHead>
                                <TableHead className="text-gray-500 font-medium py-4 text-right">Thao tác</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {banks.map((bank: any) => (
                                <TableRow key={bank.id} className="border-b border-gray-200/60 hover:bg-gray-100/40 transition-colors">
                                    <TableCell className="font-semibold text-gray-700">{bank.bankName}</TableCell>
                                    <TableCell className="text-gray-600 text-sm">{bank.accountName}</TableCell>
                                    <TableCell>
                                        <code className="bg-white px-2 py-1 rounded text-blue-500 border border-gray-200 text-sm font-bold tracking-wider">{bank.accountNumber}</code>
                                    </TableCell>
                                    <TableCell className="text-gray-500 text-sm">{bank.branch || '—'}</TableCell>
                                    <TableCell className="text-center">
                                        {bank.isDefault && (
                                            <Badge variant="outline" className="bg-yellow-500/10 text-yellow-500 border-yellow-500/20 font-normal">
                                                <Star className="w-3 h-3 mr-1 fill-yellow-500" /> Mặc định
                                            </Badge>
                                        )}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex justify-end gap-1">
                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-gray-500 hover:text-blue-700"
                                                onClick={() => { setForm(bank); setEditingId(bank.id); setDialog('edit'); }}>
                                                <Edit className="h-4 w-4" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-red-400 hover:text-red-500"
                                                onClick={() => deleteMutation.mutate(bank.id)}>
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                            {banks.length === 0 && (
                                <TableRow><TableCell colSpan={6} className="text-center text-gray-400 py-8">Chưa có tài khoản ngân hàng nào.</TableCell></TableRow>
                            )}
                        </TableBody>
                    </Table>
                </Card>
            )}

            <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4 flex gap-4">
                <Star className="h-6 w-6 text-blue-400 shrink-0" />
                <div className="space-y-1 text-sm text-blue-700">
                    <p className="font-semibold">Tính năng thanh toán tự động (VietQR)</p>
                    <p className="opacity-80">Số tài khoản được đánh dấu "Mặc định" sẽ được sử dụng để tạo mã QR Code động trên Hóa Đơn Khách Hàng và trong Trang Đặt Phòng Online.</p>
                </div>
            </div>

            <Dialog open={!!dialog} onOpenChange={() => setDialog(null)}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{dialog === 'create' ? 'Thêm tài khoản ngân hàng' : 'Chỉnh sửa tài khoản'}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3">
                        <Input placeholder="Tên ngân hàng (VD: Vietcombank)" value={form.bankName} onChange={e => setForm(p => ({ ...p, bankName: e.target.value }))} />
                        <Input placeholder="Số tài khoản" value={form.accountNumber} onChange={e => setForm(p => ({ ...p, accountNumber: e.target.value }))} />
                        <Input placeholder="Chủ tài khoản" value={form.accountName} onChange={e => setForm(p => ({ ...p, accountName: e.target.value }))} />
                        <Input placeholder="Chi nhánh (tùy chọn)" value={form.branch || ''} onChange={e => setForm(p => ({ ...p, branch: e.target.value }))} />
                        <label className="flex items-center gap-2 text-sm text-gray-600">
                            <input type="checkbox" checked={form.isDefault} onChange={e => setForm(p => ({ ...p, isDefault: e.target.checked }))} className="rounded" />
                            Đặt làm tài khoản mặc định
                        </label>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialog(null)}>Hủy</Button>
                        <Button onClick={() => saveMutation.mutate(form)} disabled={!form.bankName || !form.accountNumber || !form.accountName || saveMutation.isPending}>Lưu</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
