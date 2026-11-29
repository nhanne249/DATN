'use client';

import { useEffect, useState, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from '@/components/ui/dialog';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from '@/components/ui/tabs';
import axiosInstance from '@/lib/axios';
import { toast } from 'sonner';
import {
    Shield,
    Plus,
    Pencil,
    Trash2,
    RefreshCw,
    Database,
    Zap,
    Grid3X3,
    Lock,
    Unlock,
} from 'lucide-react';

// ── Types ──────────────────────────────────────────────────────────────────

interface PermissionResource {
    id: string;
    key: string;
    name: string;
    type: string;
    isLocked: boolean;
    isActive: boolean;
}

interface PermissionAction {
    id: string;
    code: string;
    name: string;
    isSystem: boolean;
    isActive: boolean;
}

interface PermissionRole {
    id: string;
    code: string;
    name: string;
    isSystem: boolean;
    isActive: boolean;
}

interface PermissionMatrix {
    roles: PermissionRole[];
    resources: PermissionResource[];
    actions: PermissionAction[];
    matrix: Record<string, Record<string, string[]>>;
}

// ── Resources Tab ──────────────────────────────────────────────────────────

function ResourcesTab() {
    const [resources, setResources] = useState<PermissionResource[]>([]);
    const [loading, setLoading] = useState(true);
    const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
    const [editing, setEditing] = useState<PermissionResource | null>(null);
    const [form, setForm] = useState({ key: '', name: '', type: 'ENTITY' });
    const [deleteTarget, setDeleteTarget] = useState<PermissionResource | null>(null);

    const fetchResources = useCallback(async () => {
        try {
            setLoading(true);
            const res = await axiosInstance.get('/permissions/resources');
            setResources(res.data.data || res.data);
        } catch {
            toast.error('Không thể tải danh sách resource');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchResources(); }, [fetchResources]);

    const handleSave = async () => {
        if (!form.key.trim() || !form.name.trim()) {
            toast.error('Vui lòng nhập đầy đủ thông tin');
            return;
        }
        try {
            if (editing) {
                await axiosInstance.patch(`/permissions/resources/${editing.id}`, { name: form.name, type: form.type });
                toast.success('Đã cập nhật resource');
            } else {
                await axiosInstance.post('/permissions/resources', form);
                toast.success('Đã tạo resource mới');
            }
            setDialog(null);
            fetchResources();
        } catch (err: any) {
            toast.error(err?.response?.data?.message || 'Thao tác thất bại');
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        try {
            await axiosInstance.delete(`/permissions/resources/${deleteTarget.id}`);
            toast.success('Đã xóa resource');
            setDeleteTarget(null);
            fetchResources();
        } catch (err: any) {
            toast.error(err?.response?.data?.message || 'Xóa thất bại');
        }
    };

    const entityResources = resources.filter((r) => r.type === 'ENTITY');
    const pageResources = resources.filter((r) => r.type === 'PAGE');

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">Quản lý các resource (đối tượng) mà hệ thống kiểm soát quyền truy cập.</p>
                <Button size="sm" onClick={() => { setForm({ key: '', name: '', type: 'ENTITY' }); setEditing(null); setDialog('create'); }}>
                    <Plus className="h-4 w-4 mr-1" /> Thêm Resource
                </Button>
            </div>

            {loading ? (
                <div className="flex items-center justify-center py-12 text-gray-400">
                    <RefreshCw className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
                </div>
            ) : (
                <div className="space-y-6">
                    {/* Entity Resources */}
                    <div>
                        <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                            <Database className="h-4 w-4" /> Entity Resources ({entityResources.length})
                        </h3>
                        <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                            {entityResources.map((r) => (
                                <div key={r.id} className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 group">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <code className="text-xs text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">{r.key}</code>
                                        <span className="text-sm text-gray-700 truncate">{r.name}</span>
                                        {r.isLocked && <Lock className="h-3 w-3 text-gray-400 shrink-0" />}
                                    </div>
                                    {!r.isLocked && (
                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setForm({ key: r.key, name: r.name, type: r.type }); setEditing(r); setDialog('edit'); }}>
                                                <Pencil className="h-3.5 w-3.5" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-red-400" onClick={() => setDeleteTarget(r)}>
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Page Resources */}
                    <div>
                        <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                            <Grid3X3 className="h-4 w-4" /> Page Resources ({pageResources.length})
                        </h3>
                        <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                            {pageResources.map((r) => (
                                <div key={r.id} className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 group">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <code className="text-xs text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded shrink-0">{r.key}</code>
                                        <span className="text-sm text-gray-700 truncate">{r.name}</span>
                                        {r.isLocked && <Lock className="h-3 w-3 text-gray-400 shrink-0" />}
                                    </div>
                                    {!r.isLocked && (
                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setForm({ key: r.key, name: r.name, type: r.type }); setEditing(r); setDialog('edit'); }}>
                                                <Pencil className="h-3.5 w-3.5" />
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-7 w-7 text-red-400" onClick={() => setDeleteTarget(r)}>
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Create/Edit Dialog */}
            <Dialog open={!!dialog} onOpenChange={() => setDialog(null)}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{dialog === 'create' ? 'Thêm Resource mới' : 'Chỉnh sửa Resource'}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3">
                        <div>
                            <Label>Key (mã định danh)</Label>
                            <Input placeholder="VD: entity.booking, page.reports" value={form.key} onChange={(e) => setForm((p) => ({ ...p, key: e.target.value }))} disabled={!!editing} className="mt-1" />
                            <p className="text-xs text-gray-400 mt-1">Định dạng: <code>entity.ten</code> hoặc <code>page.ten</code></p>
                        </div>
                        <div>
                            <Label>Tên hiển thị</Label>
                            <Input placeholder="VD: Đặt phòng, Lịch khách sạn" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} className="mt-1" />
                        </div>
                        <div>
                            <Label>Loại resource</Label>
                            <Select value={form.type} onValueChange={(v) => setForm((p) => ({ ...p, type: v }))}>
                                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="ENTITY">ENTITY (đối tượng dữ liệu)</SelectItem>
                                    <SelectItem value="PAGE">PAGE (trang giao diện)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialog(null)}>Hủy</Button>
                        <Button onClick={handleSave}>{editing ? 'Cập nhật' : 'Tạo mới'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Delete Confirmation */}
            <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Xóa resource &quot;{deleteTarget?.key}&quot;?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Tất cả quyền liên quan đến resource này sẽ bị xóa. Hành động này không thể hoàn tác.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Hủy</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">Xóa</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

// ── Actions Tab ────────────────────────────────────────────────────────────

function ActionsTab() {
    const [actions, setActions] = useState<PermissionAction[]>([]);
    const [loading, setLoading] = useState(true);
    const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
    const [editing, setEditing] = useState<PermissionAction | null>(null);
    const [form, setForm] = useState({ code: '', name: '' });
    const [deleteTarget, setDeleteTarget] = useState<PermissionAction | null>(null);

    const fetchActions = useCallback(async () => {
        try {
            setLoading(true);
            const res = await axiosInstance.get('/permissions/actions');
            setActions(res.data.data || res.data);
        } catch {
            toast.error('Không thể tải danh sách action');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchActions(); }, [fetchActions]);

    const handleSave = async () => {
        if (!form.code.trim() || !form.name.trim()) {
            toast.error('Vui lòng nhập đầy đủ thông tin');
            return;
        }
        try {
            if (editing) {
                await axiosInstance.patch(`/permissions/actions/${editing.id}`, { name: form.name });
                toast.success('Đã cập nhật action');
            } else {
                await axiosInstance.post('/permissions/actions', form);
                toast.success('Đã tạo action mới');
            }
            setDialog(null);
            fetchActions();
        } catch (err: any) {
            toast.error(err?.response?.data?.message || 'Thao tác thất bại');
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        try {
            await axiosInstance.delete(`/permissions/actions/${deleteTarget.id}`);
            toast.success('Đã xóa action');
            setDeleteTarget(null);
            fetchActions();
        } catch (err: any) {
            toast.error(err?.response?.data?.message || 'Xóa thất bại');
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">Quản lý các hành động (action) mà quyền có thể thực hiện trên resource.</p>
                <Button size="sm" onClick={() => { setForm({ code: '', name: '' }); setEditing(null); setDialog('create'); }}>
                    <Plus className="h-4 w-4 mr-1" /> Thêm Action
                </Button>
            </div>

            {loading ? (
                <div className="flex items-center justify-center py-12 text-gray-400">
                    <RefreshCw className="mr-2 h-5 w-5 animate-spin" /> Đang tải...
                </div>
            ) : (
                <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                    {actions.map((a) => (
                        <div key={a.id} className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 group">
                            <div className="flex items-center gap-2">
                                <code className="text-xs text-violet-600 bg-violet-50 px-1.5 py-0.5 rounded">{a.code}</code>
                                <span className="text-sm text-gray-700">{a.name}</span>
                                {a.isSystem && <Badge variant="outline" className="text-[10px] border-gray-300 text-gray-400">System</Badge>}
                            </div>
                            {!a.isSystem && (
                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setForm({ code: a.code, name: a.name }); setEditing(a); setDialog('edit'); }}>
                                        <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-400" onClick={() => setDeleteTarget(a)}>
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Create/Edit Dialog */}
            <Dialog open={!!dialog} onOpenChange={() => setDialog(null)}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{dialog === 'create' ? 'Thêm Action mới' : 'Chỉnh sửa Action'}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-3">
                        <div>
                            <Label>Mã code</Label>
                            <Input placeholder="VD: view, create, approve, publish" value={form.code} onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))} disabled={!!editing} className="mt-1" />
                        </div>
                        <div>
                            <Label>Tên hiển thị</Label>
                            <Input placeholder="VD: Xem, Tạo mới, Duyệt, Xuất dữ liệu" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} className="mt-1" />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialog(null)}>Hủy</Button>
                        <Button onClick={handleSave}>{editing ? 'Cập nhật' : 'Tạo mới'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Delete Confirmation */}
            <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Xóa action &quot;{deleteTarget?.code}&quot;?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Tất cả quyền sử dụng action này sẽ bị xóa. Hành động này không thể hoàn tác.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Hủy</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">Xóa</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

// ── Permission Matrix Tab ──────────────────────────────────────────────────

function MatrixTab() {
    const [matrix, setMatrix] = useState<PermissionMatrix | null>(null);
    const [loading, setLoading] = useState(true);
    const [selectedRole, setSelectedRole] = useState<string>('');
    const [pendingChanges, setPendingChanges] = useState<Record<string, Record<string, string[]>>>({});
    const [saving, setSaving] = useState(false);

    const fetchMatrix = useCallback(async () => {
        try {
            setLoading(true);
            const res = await axiosInstance.get('/permissions/matrix');
            setMatrix(res.data.data || res.data);
        } catch {
            toast.error('Không thể tải ma trận quyền');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchMatrix(); }, [fetchMatrix]);

    useEffect(() => {
        if (matrix && !selectedRole && matrix.roles.length > 0) {
            // Select first non-admin role
            const nonAdmin = matrix.roles.find((r) => r.code !== 'admin');
            if (nonAdmin) setSelectedRole(nonAdmin.id);
        }
    }, [matrix, selectedRole]);

    const currentRole = matrix?.roles.find((r) => r.id === selectedRole);
    const getCellActions = (resourceId: string): string[] => {
        if (pendingChanges[resourceId]) return pendingChanges[resourceId]?.['current'] || [];
        return matrix?.matrix[selectedRole]?.[resourceId] || [];
    };

    const toggleAction = (resourceId: string, actionId: string) => {
        const current = getCellActions(resourceId);
        const updated = current.includes(actionId)
            ? current.filter((a) => a !== actionId)
            : [...current, actionId];

        setPendingChanges((prev) => ({
            ...prev,
            [resourceId]: { current: updated },
        }));
    };

    const handleSave = async () => {
        if (!selectedRole) return;
        setSaving(true);
        try {
            const permissions = Object.entries(pendingChanges).map(([resourceId, val]) => ({
                resourceId,
                actionIds: val['current'] || [],
            }));

            // Also include resources that weren't changed (keep existing)
            if (matrix) {
                for (const resource of matrix.resources) {
                    if (!pendingChanges[resource.id]) {
                        const existing = matrix.matrix[selectedRole]?.[resource.id] || [];
                        permissions.push({ resourceId: resource.id, actionIds: existing });
                    }
                }
            }

            await axiosInstance.put(`/permissions/matrix/${selectedRole}`, { permissions });
            toast.success('Đã lưu ma trận quyền');
            setPendingChanges({});
            fetchMatrix();
        } catch {
            toast.error('Lưu thất bại');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center py-12 text-gray-400">
                <RefreshCw className="mr-2 h-5 w-5 animate-spin" /> Đang tải ma trận quyền...
            </div>
        );
    }

    if (!matrix) return null;

    const entityResources = matrix.resources.filter((r) => r.type === 'ENTITY');
    const pageResources = matrix.resources.filter((r) => r.type === 'PAGE');
    const hasChanges = Object.keys(pendingChanges).length > 0;

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                    <Label className="text-sm font-medium">Vai trò:</Label>
                    <Select
                        value={selectedRole}
                        onValueChange={(value) => {
                            setSelectedRole(value);
                            setPendingChanges({});
                        }}
                    >
                        <SelectTrigger className="w-64"><SelectValue placeholder="Chọn vai trò" /></SelectTrigger>
                        <SelectContent>
                            {matrix.roles.filter((r) => r.code !== 'admin').map((r) => (
                                <SelectItem key={r.id} value={r.id}>
                                    {r.name} {r.isSystem ? '(System)' : ''}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                {hasChanges && (
                    <Button onClick={handleSave} disabled={saving} className="bg-blue-600 hover:bg-blue-700">
                        {saving ? 'Đang lưu...' : `Lưu thay đổi (${Object.keys(pendingChanges).length} resource)`}
                    </Button>
                )}
            </div>

            {/* Entity Permission Matrix */}
            <Card className="border-gray-200">
                <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                        <Database className="h-4 w-4" /> Entity Permissions — {currentRole?.name || '...'}
                    </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto p-0">
                    <table className="w-full text-sm border-collapse">
                        <thead>
                            <tr className="border-b border-gray-200 bg-gray-50">
                                <th className="sticky left-0 z-10 bg-gray-50 px-3 py-2.5 text-left font-medium text-gray-600 min-w-[180px]">Resource</th>
                                {matrix.actions.map((a) => (
                                    <th key={a.id} className="px-2 py-2.5 text-center font-medium text-gray-600 min-w-[70px]">
                                        <span className="text-xs">{a.name}</span>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {entityResources.map((r) => {
                                const cellActions = getCellActions(r.id);
                                return (
                                    <tr key={r.id} className="border-b border-gray-100 hover:bg-gray-50/50">
                                        <td className="sticky left-0 z-10 bg-white px-3 py-2 hover:bg-gray-50/50">
                                            <div className="flex items-center gap-2">
                                                <code className="text-xs text-blue-600">{r.key}</code>
                                                <span className="text-xs text-gray-500 truncate max-w-[120px]">{r.name}</span>
                                            </div>
                                        </td>
                                        {matrix.actions.map((a) => (
                                            <td key={a.id} className="px-2 py-2 text-center">
                                                <button
                                                    className={`h-5 w-5 rounded border transition-all ${cellActions.includes(a.id)
                                                            ? 'bg-violet-500 border-violet-500'
                                                            : 'bg-white border-gray-300 hover:border-violet-300'
                                                        }`}
                                                    onClick={() => toggleAction(r.id, a.id)}
                                                    title={`${r.name} → ${a.name}`}
                                                />
                                            </td>
                                        ))}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </CardContent>
            </Card>

            {/* Page Permission Matrix */}
            <Card className="border-gray-200">
                <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                        <Grid3X3 className="h-4 w-4" /> Page Permissions
                    </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto p-0">
                    <table className="w-full text-sm border-collapse">
                        <thead>
                            <tr className="border-b border-gray-200 bg-gray-50">
                                <th className="sticky left-0 z-10 bg-gray-50 px-3 py-2.5 text-left font-medium text-gray-600 min-w-[180px]">Page</th>
                                {matrix.actions.filter((a) => a.code === 'view').map((a) => (
                                    <th key={a.id} className="px-2 py-2.5 text-center font-medium text-gray-600 min-w-[70px]">
                                        <span className="text-xs">{a.name}</span>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {pageResources.map((r) => {
                                const cellActions = getCellActions(r.id);
                                const viewAction = matrix.actions.find((a) => a.code === 'view');
                                return (
                                    <tr key={r.id} className="border-b border-gray-100 hover:bg-gray-50/50">
                                        <td className="sticky left-0 z-10 bg-white px-3 py-2 hover:bg-gray-50/50">
                                            <div className="flex items-center gap-2">
                                                <code className="text-xs text-emerald-600">{r.key}</code>
                                                <span className="text-xs text-gray-500 truncate max-w-[120px]">{r.name}</span>
                                            </div>
                                        </td>
                                        {viewAction && (
                                            <td className="px-2 py-2 text-center">
                                                <button
                                                    className={`h-5 w-5 rounded border transition-all ${cellActions.includes(viewAction.id)
                                                            ? 'bg-emerald-500 border-emerald-500'
                                                            : 'bg-white border-gray-300 hover:border-emerald-300'
                                                        }`}
                                                    onClick={() => toggleAction(r.id, viewAction.id)}
                                                    title={`${r.name} → Xem`}
                                                />
                                            </td>
                                        )}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </CardContent>
            </Card>

            <div className="flex flex-wrap gap-3 text-xs text-gray-500">
                <span className="font-medium text-gray-600">Ghi chú:</span>
                <span><span className="inline-block h-3 w-3 rounded-sm bg-violet-500 align-middle mr-1" /> = Cho phép</span>
                <span><span className="inline-block h-3 w-3 rounded-sm border border-gray-300 bg-white align-middle mr-1" /> = Không cho phép</span>
                <span><span className="inline-block h-3 w-3 rounded-sm bg-emerald-500 align-middle mr-1" /> = Xem trang</span>
            </div>
        </div>
    );
}

// ── Main Page ──────────────────────────────────────────────────────────────

export default function PermissionManagementPage() {
    return (
        <div className="space-y-6">
            <div className="flex items-center gap-3">
                <Shield className="h-6 w-6 text-blue-600" />
                <div>
                    <h1 className="text-xl font-bold text-gray-900">Quản lý quyền truy cập</h1>
                    <p className="text-sm text-gray-500">
                        Tạo và quản lý Resource, Action, rồi gán quyền cho từng vai trò
                    </p>
                </div>
            </div>

            <Tabs defaultValue="resources" className="space-y-4">
                <TabsList>
                    <TabsTrigger value="resources" className="gap-1.5">
                        <Database className="h-4 w-4" /> Resources
                    </TabsTrigger>
                    <TabsTrigger value="actions" className="gap-1.5">
                        <Zap className="h-4 w-4" /> Actions
                    </TabsTrigger>
                    <TabsTrigger value="matrix" className="gap-1.5">
                        <Grid3X3 className="h-4 w-4" /> Ma trận quyền
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="resources">
                    <Card className="border-gray-200">
                        <CardContent className="pt-6">
                            <ResourcesTab />
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="actions">
                    <Card className="border-gray-200">
                        <CardContent className="pt-6">
                            <ActionsTab />
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="matrix">
                    <MatrixTab />
                </TabsContent>
            </Tabs>
        </div>
    );
}
