'use client';

import React, { useMemo, useState } from 'react';
import { CheckSquare, Plus, Search, Clock, Check, Edit2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Card } from '@/components/ui/card';
import { format } from 'date-fns';
import { useAuthStore } from '@/store/use-auth-store';
import { useTasks, useTaskMutation } from '@/features/tasks/hooks/use-tasks';
import { TaskModal } from '@/features/tasks/components/TaskModal';
import { CreateTaskDto, Task, TaskStatus, UpdateTaskDto } from '@/features/tasks/types';

export default function HousekeepingPage() {
    const { activePropertyId } = useAuthStore();
    const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
    const { data: tasksRaw } = useTasks(propertyId);
    const { createTask, updateTask, isCreating, isUpdating } = useTaskMutation(propertyId);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingTask, setEditingTask] = useState<Task | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [typeFilter, setTypeFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');

    const tasks = useMemo<Task[]>(() => {
        const raw: unknown = tasksRaw;
        return (Array.isArray(raw) ? raw : (raw as { data?: unknown[] } | null)?.data || []) as Task[];
    }, [tasksRaw]);

    const filteredTasks = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        return tasks.filter((t) => {
            if (typeFilter !== 'all' && t.type !== typeFilter) return false;
            if (statusFilter !== 'all' && t.status !== statusFilter) return false;
            if (!term) return true;
            return (
                t.title?.toLowerCase().includes(term) ||
                t.description?.toLowerCase().includes(term) ||
                String(t.room?.roomNumber ?? '').toLowerCase().includes(term)
            );
        });
    }, [tasks, searchTerm, typeFilter, statusFilter]);

    const pendingTasks = filteredTasks.filter(t => t.status !== TaskStatus.COMPLETED);
    const completedTasks = filteredTasks.filter(t => t.status === TaskStatus.COMPLETED);

    const handleCompleteTask = async (id: string) => {
        try {
            await updateTask({ id, dto: { status: TaskStatus.COMPLETED } });
        } catch (error) {
            console.error(error);
        }
    };

    const handleSaveTask = async (data: CreateTaskDto | UpdateTaskDto) => {
        if (editingTask) {
            await updateTask({ id: editingTask.id, dto: data as UpdateTaskDto });
        } else {
            await createTask(data as CreateTaskDto);
        }
    };

    const getTypeBadge = (type: string) => {
        const typeMap: Record<string, { label: string, color: string }> = {
            HOUSEKEEPING: { label: 'Dọn dẹp', color: 'bg-violet-500/10 text-violet-500 border-violet-500/20' },
            MAINTENANCE: { label: 'Bảo trì', color: 'bg-orange-500/10 text-orange-500 border-orange-500/20' },
            OTHER: { label: 'Khác', color: 'bg-zinc-500/10 text-gray-400 border-zinc-500/20' },
        };
        const t = typeMap[type] || typeMap.OTHER;
        return <Badge variant="outline" className={t.color}>{t.label}</Badge>;
    };

    return (
        <div className="flex-1 space-y-4 p-8 pt-6">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight">Lịch dọn phòng</h2>
                    <p className="text-muted-foreground mt-1">
                        Quản lý các công việc dọn dẹp buồng phòng hằng ngày và khi khách trả phòng.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Button onClick={() => { setEditingTask(null); setIsModalOpen(true); }} disabled={!propertyId}>
                        <Plus className="mr-2 h-4 w-4" />
                        Thêm lịch dọn
                    </Button>
                </div>
            </div>

            <div className="flex items-center space-x-2 mb-6 mt-4">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Tìm kiếm công việc phòng..."
                        className="pl-8"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                    <SelectTrigger className="w-[180px]">
                        <SelectValue placeholder="Loại công việc" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Tất cả loại</SelectItem>
                        <SelectItem value="HOUSEKEEPING">Dọn dẹp</SelectItem>
                        <SelectItem value="MAINTENANCE">Bảo trì</SelectItem>
                        <SelectItem value="OTHER">Khác</SelectItem>
                    </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-[180px]">
                        <SelectValue placeholder="Trạng thái" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Tất cả trạng thái</SelectItem>
                        <SelectItem value="PENDING">Chờ xử lý</SelectItem>
                        <SelectItem value="IN_PROGRESS">Đang làm</SelectItem>
                        <SelectItem value="COMPLETED">Hoàn thành</SelectItem>
                    </SelectContent>
                </Select>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* CỘT TRÁI: CẦN DỌN */}
                <div className="space-y-4">
                    <div className="bg-gray-50 border border-gray-200 rounded-md p-3 flex justify-between items-center">
                        <h3 className="font-semibold text-gray-800 flex items-center">
                            <Clock className="w-4 h-4 mr-2 text-amber-500" /> Cần dọn dẹp
                        </h3>
                        <Badge variant="secondary" className="bg-amber-500/10 text-amber-500 border-amber-500/20 border hover:bg-amber-500/20">
                            {pendingTasks.length} công việc
                        </Badge>
                    </div>

                    <Card className="bg-white border-gray-200">
                        <Table>
                            <TableHeader>
                                <TableRow className="border-gray-200 hover:bg-transparent">
                                    <TableHead className="text-gray-500">Yêu cầu</TableHead>
                                    <TableHead className="text-gray-500">Phòng</TableHead>
                                    <TableHead className="text-right text-gray-500">Hành động</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {pendingTasks.map((task) => (
                                    <TableRow key={task.id} className="border-gray-200 hover:bg-gray-50">
                                        <TableCell>
                                            <span className="font-medium text-gray-800 block">{task.title}</span>
                                            <div className="flex items-center gap-2 mt-1">
                                                <span className="text-xs text-gray-400 flex items-center"><Clock className="w-3 h-3 mr-1" /> {format(new Date(task.createdAt), "HH:mm")}</span>
                                                {getTypeBadge(task.type)}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            {task.roomId ? <Badge variant="secondary" className="bg-gray-100 text-gray-600 pointer-events-none text-sm px-2 py-1">P. {task.room?.roomNumber || task.roomId.substring(0, 4)}</Badge> : '-'}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex items-center justify-end gap-1.5">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="text-gray-500 hover:text-blue-600"
                                                    onClick={() => { setEditingTask(task); setIsModalOpen(true); }}
                                                    title="Chỉnh sửa"
                                                >
                                                    <Edit2 className="w-4 h-4" />
                                                </Button>
                                                <Button variant="outline" size="sm" className="bg-emerald-600/10 text-emerald-500 border-emerald-600/20 hover:bg-emerald-600 hover:text-blue-700" onClick={() => handleCompleteTask(task.id)}>
                                                    <Check className="w-4 h-4 mr-1" />
                                                    Hoàn thành
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                                {pendingTasks.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={3} className="text-center py-12 text-gray-400 text-sm flex flex-col items-center justify-center">
                                            <CheckSquare className="w-8 h-8 mb-2 opacity-20" />
                                            Tuyệt vời! Bạn không còn phòng nào cần dọn lúc này.
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </Card>
                </div>

                {/* CỘT PHẢI: ĐÃ DỌN */}
                <div className="space-y-4">
                    <div className="bg-gray-50 border border-gray-200 rounded-md p-3 flex justify-between items-center">
                        <h3 className="font-semibold text-gray-800 flex items-center">
                            <CheckSquare className="w-4 h-4 mr-2 text-emerald-500" /> Đã hoàn thành
                        </h3>
                        <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/20 border hover:bg-emerald-500/20">
                            {completedTasks.length} công việc
                        </Badge>
                    </div>

                    <Card className="bg-white border-gray-200">
                        <Table>
                            <TableHeader>
                                <TableRow className="border-gray-200 hover:bg-transparent">
                                    <TableHead className="text-gray-500">Yêu cầu</TableHead>
                                    <TableHead className="text-gray-500">Phòng</TableHead>
                                    <TableHead className="text-gray-500">Hoàn thành lúc</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {completedTasks.map((task) => (
                                    <TableRow key={task.id} className="border-gray-200 hover:bg-gray-50 opacity-60">
                                        <TableCell>
                                            <span className="font-medium text-gray-600 block line-through">{task.title}</span>
                                            <div className="flex items-center gap-2 mt-1">
                                                {getTypeBadge(task.type)}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            {task.roomId ? <Badge variant="secondary" className="bg-gray-100/50 text-gray-400 pointer-events-none text-sm px-2 py-1">P. {task.room?.roomNumber || task.roomId.substring(0, 4)}</Badge> : '-'}
                                        </TableCell>
                                        <TableCell>
                                            <span className="text-gray-500 text-sm flex items-center"><Check className="w-3 h-3 mr-1 text-emerald-500" /> {task.updatedAt ? format(new Date(task.updatedAt), "HH:mm") : '-'}</span>
                                        </TableCell>
                                    </TableRow>
                                ))}
                                {completedTasks.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={3} className="text-center py-12 text-gray-400 text-sm">Chưa có phòng nào dọn xong hôm nay</TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </Card>
                </div>
            </div>

            <TaskModal
                isOpen={isModalOpen}
                onClose={() => { setIsModalOpen(false); setEditingTask(null); }}
                task={editingTask}
                onSubmit={handleSaveTask}
                isPending={isCreating || isUpdating}
                propertyId={propertyId}
            />
        </div>
    );
}
