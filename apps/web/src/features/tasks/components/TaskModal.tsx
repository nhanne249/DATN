'use client';

import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Task, TaskStatus, TaskType } from '@/features/tasks/types';
import { useRooms } from '@/features/rooms/hooks/use-rooms';
import { staffService } from '@/features/settings/services/staff.service';
import { format } from 'date-fns';

const NONE_VALUE = '__none__';

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task | null;
  onSubmit: (data: any) => Promise<void>;
  isPending: boolean;
  propertyId: string;
}

export function TaskModal({ isOpen, onClose, task, onSubmit, isPending, propertyId }: TaskModalProps) {
  const { data: roomsData } = useRooms(isOpen ? propertyId : '');
  const rooms = Array.isArray(roomsData) ? roomsData : [];

  const { data: staffData } = useQuery({
    queryKey: ['staff', propertyId],
    queryFn: () =>
      staffService.list().then((res) => (Array.isArray(res.data) ? res.data : [])),
    enabled: isOpen && !!propertyId,
  });
  const staffList = Array.isArray(staffData) ? staffData : [];

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    type: TaskType.HOUSEKEEPING,
    status: TaskStatus.PENDING,
    dueDate: '',
    roomId: '',
    assigneeId: '',
  });

  useEffect(() => {
    if (task) {
      setFormData({
        title: task.title,
        description: task.description || '',
        type: task.type,
        status: task.status,
        dueDate: task.dueDate ? format(new Date(task.dueDate), "yyyy-MM-dd'T'HH:mm") : '',
        roomId: task.roomId || '',
        assigneeId: task.assigneeId || '',
      });
    } else {
      setFormData({
        title: '',
        description: '',
        type: TaskType.HOUSEKEEPING,
        status: TaskStatus.PENDING,
        dueDate: '',
        roomId: '',
        assigneeId: '',
      });
    }
  }, [task, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: formData.title.trim(),
      description: formData.description.trim() || undefined,
      type: formData.type,
      status: formData.status,
      dueDate: formData.dueDate ? new Date(formData.dueDate).toISOString() : undefined,
      roomId: formData.roomId || undefined,
      assigneeId: formData.assigneeId || undefined,
    };

    try {
      await onSubmit(task ? payload : { ...payload, propertyId });
      onClose();
    } catch {
      // Error toast is handled by the task mutation hook
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px] bg-white border-gray-200 text-gray-900">
        <DialogHeader>
          <DialogTitle>{task ? 'Chỉnh sửa công việc' : 'Tạo công việc mới'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>Tiêu đề *</Label>
            <Input
              required
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              className="bg-gray-50 border-gray-200"
              placeholder="Nhập tiêu đề công việc"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Loại công việc</Label>
              <Select
                value={formData.type}
                onValueChange={(value: TaskType) => setFormData({ ...formData, type: value })}
              >
                <SelectTrigger className="bg-gray-50 border-gray-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border-gray-200 text-gray-900">
                  <SelectItem value={TaskType.HOUSEKEEPING}>Dọn phòng</SelectItem>
                  <SelectItem value={TaskType.MAINTENANCE}>Bảo trì</SelectItem>
                  <SelectItem value={TaskType.OTHER}>Khác</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Trạng thái</Label>
              <Select
                value={formData.status}
                onValueChange={(value: TaskStatus) => setFormData({ ...formData, status: value })}
              >
                <SelectTrigger className="bg-gray-50 border-gray-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border-gray-200 text-gray-900">
                  <SelectItem value={TaskStatus.PENDING}>Chờ thực hiện</SelectItem>
                  <SelectItem value={TaskStatus.IN_PROGRESS}>Đang làm</SelectItem>
                  <SelectItem value={TaskStatus.COMPLETED}>Đã xong</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Phòng</Label>
              <Select
                value={formData.roomId || NONE_VALUE}
                onValueChange={(value) =>
                  setFormData({ ...formData, roomId: value === NONE_VALUE ? '' : value })
                }
              >
                <SelectTrigger className="bg-gray-50 border-gray-200">
                  <SelectValue placeholder="Không chọn" />
                </SelectTrigger>
                <SelectContent className="bg-white border-gray-200 text-gray-900 max-h-60">
                  <SelectItem value={NONE_VALUE}>Không chọn</SelectItem>
                  {rooms.map((room) => (
                    <SelectItem key={room.id} value={room.id}>
                      Phòng {room.roomNumber}
                      {room.roomType?.name ? ` (${room.roomType.name})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Nhân viên phụ trách</Label>
              <Select
                value={formData.assigneeId || NONE_VALUE}
                onValueChange={(value) =>
                  setFormData({ ...formData, assigneeId: value === NONE_VALUE ? '' : value })
                }
              >
                <SelectTrigger className="bg-gray-50 border-gray-200">
                  <SelectValue placeholder="Không chọn" />
                </SelectTrigger>
                <SelectContent className="bg-white border-gray-200 text-gray-900 max-h-60">
                  <SelectItem value={NONE_VALUE}>Không chọn</SelectItem>
                  {staffList.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {member.name}
                      {member.isLocked ? ' (Đã khóa)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Hạn hoàn thành</Label>
            <Input
              type="datetime-local"
              value={formData.dueDate}
              onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
              className="bg-gray-50 border-gray-200 text-gray-900 [color-scheme:light]"
            />
          </div>

          <div className="space-y-2">
            <Label>Mô tả</Label>
            <Textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="bg-gray-50 border-gray-200 resize-none"
              rows={3}
              placeholder="Chi tiết công việc..."
            />
          </div>

          <DialogFooter className="pt-4">
            <Button type="button" variant="ghost" onClick={onClose} className="text-gray-500">
              Hủy
            </Button>
            <Button type="submit" disabled={isPending} className="bg-blue-600 hover:bg-blue-700">
              {isPending ? 'Đang lưu...' : task ? 'Cập nhật' : 'Tạo mới'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
