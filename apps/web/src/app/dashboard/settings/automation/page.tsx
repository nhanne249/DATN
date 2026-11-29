'use client';

import { useState } from 'react';
import {
  Zap,
  Mail,
  Plus,
  Play,
  Pause,
  Trash2,
  Edit2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
import { useAutomation } from '@/features/automation/hooks/use-automation';
import type {
  AutomationAction,
  AutomationFlow,
  EmailTemplate,
} from '@/features/automation/services/automation.service';
import { useAuthStore } from '@/store/use-auth-store';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';

const TRIGGER_OPTIONS = [
  { value: 'booking_created', label: 'Khi có đặt phòng mới' },
  { value: 'booking_confirmed', label: 'Khi xác nhận đặt phòng' },
  { value: 'guest_checkin', label: 'Khi khách Check-in' },
  { value: 'guest_checkout', label: 'Khi khách Check-out' },
  { value: 'booking_cancelled', label: 'Khi hủy đặt phòng' },
  { value: 'payment_received', label: 'Khi nhận thanh toán' },
  { value: 'task_created', label: 'Khi tạo công việc mới' },
];

const ACTION_OPTIONS = [
  { value: 'send_email', label: 'Gửi email thông báo' },
  { value: 'create_task', label: 'Tạo công việc dọn phòng' },
  { value: 'send_notification', label: 'Gửi thông báo nội bộ' },
];

const TRIGGER_LABELS: Record<string, string> = Object.fromEntries(
  TRIGGER_OPTIONS.map((t) => [t.value, t.label]),
);

const ACTION_LABELS: Record<string, string> = Object.fromEntries(
  ACTION_OPTIONS.map((a) => [a.value, a.label]),
);

function formatFlowActions(
  actions: AutomationAction[] | undefined,
  templates: EmailTemplate[],
): string {
  if (!Array.isArray(actions) || actions.length === 0) {
    return 'Chưa cấu hình hành động';
  }
  return actions
    .map((act) => {
      const base = ACTION_LABELS[act.type] || act.type || 'Hành động';
      if (act.templateId) {
        const tpl = templates.find((t) => t.id === act.templateId);
        return tpl ? `${base} (${tpl.name})` : base;
      }
      if (act.note) return `${base}: ${act.note}`;
      return base;
    })
    .join(', ');
}

export default function AutomationPage() {
  const { activePropertyId: propertyId } = useAuthStore();
  const {
    templates,
    isLoadingTemplates,
    flows,
    isLoadingFlows,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    createFlow,
    updateFlow,
    deleteFlow,
    isCreatingTemplate,
    isUpdatingTemplate,
    isDeletingTemplate,
    isCreatingFlow,
    isUpdatingFlow,
    isDeletingFlow,
  } = useAutomation(propertyId || '');

  const [activeTab, setActiveTab] = useState('flows');

  // Flow dialog state
  const [flowDialogOpen, setFlowDialogOpen] = useState(false);
  const [editingFlow, setEditingFlow] = useState<AutomationFlow | null>(null);
  const [flowForm, setFlowForm] = useState({
    name: '',
    triggerEvent: 'booking_created',
    actionType: 'send_email',
    templateId: '',
    actionNote: '',
    isActive: true,
  });

  // Template dialog state
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);
  const [templateForm, setTemplateForm] = useState({
    name: '',
    subject: '',
    body: '',
    type: 'html',
  });

  // Delete confirmation state
  const [deleteFlowTarget, setDeleteFlowTarget] = useState<AutomationFlow | null>(null);
  const [deleteTemplateTarget, setDeleteTemplateTarget] = useState<EmailTemplate | null>(null);

  const openCreateFlow = () => {
    setEditingFlow(null);
    setFlowForm({
      name: '',
      triggerEvent: 'booking_created',
      actionType: 'send_email',
      templateId: templates[0]?.id || '',
      actionNote: '',
      isActive: true,
    });
    setFlowDialogOpen(true);
  };

  const openEditFlow = (flow: AutomationFlow) => {
    const firstAction = Array.isArray(flow.actions) && flow.actions.length > 0 ? flow.actions[0] : undefined;
    setEditingFlow(flow);
    setFlowForm({
      name: flow.name,
      triggerEvent: flow.triggerEvent || 'booking_created',
      actionType: firstAction?.type || 'send_email',
      templateId: firstAction?.templateId || '',
      actionNote: firstAction?.note || '',
      isActive: flow.isActive,
    });
    setFlowDialogOpen(true);
  };

  const handleSaveFlow = async () => {
    if (!propertyId) {
      toast.error('Vui lòng chọn khách sạn');
      return;
    }
    if (!flowForm.name.trim()) {
      toast.error('Vui lòng nhập tên quy trình');
      return;
    }

    const actionItem: AutomationAction = {
      type: flowForm.actionType,
      ...(flowForm.actionType === 'send_email' && flowForm.templateId
        ? { templateId: flowForm.templateId }
        : {}),
      ...(flowForm.actionNote.trim() ? { note: flowForm.actionNote.trim() } : {}),
    };

    try {
      if (editingFlow) {
        await updateFlow({
          id: editingFlow.id,
          data: {
            name: flowForm.name.trim(),
            triggerEvent: flowForm.triggerEvent,
            actions: [actionItem],
            isActive: flowForm.isActive,
          },
        });
      } else {
        await createFlow({
          name: flowForm.name.trim(),
          triggerEvent: flowForm.triggerEvent,
          actions: [actionItem],
          conditions: {},
          isActive: flowForm.isActive,
          propertyId,
        });
      }
      setFlowDialogOpen(false);
    } catch {
      // toast handled in hook
    }
  };

  const handleToggleFlow = async (flow: AutomationFlow) => {
    try {
      await updateFlow({
        id: flow.id,
        data: { isActive: !flow.isActive },
      });
    } catch {
      // toast handled in hook
    }
  };

  const handleConfirmDeleteFlow = async () => {
    if (!deleteFlowTarget) return;
    try {
      await deleteFlow(deleteFlowTarget.id);
      setDeleteFlowTarget(null);
    } catch {
      // toast handled in hook
    }
  };

  const openCreateTemplate = () => {
    setEditingTemplate(null);
    setTemplateForm({ name: '', subject: '', body: '', type: 'html' });
    setTemplateDialogOpen(true);
  };

  const openEditTemplate = (template: EmailTemplate) => {
    setEditingTemplate(template);
    setTemplateForm({
      name: template.name,
      subject: template.subject,
      body: template.body || '',
      type: template.type || 'html',
    });
    setTemplateDialogOpen(true);
  };

  const handleSaveTemplate = async () => {
    if (!propertyId) {
      toast.error('Vui lòng chọn khách sạn');
      return;
    }
    if (!templateForm.name.trim() || !templateForm.subject.trim() || !templateForm.body.trim()) {
      toast.error('Vui lòng nhập đầy đủ tên, tiêu đề và nội dung mẫu email');
      return;
    }

    try {
      if (editingTemplate) {
        await updateTemplate({
          id: editingTemplate.id,
          data: {
            name: templateForm.name.trim(),
            subject: templateForm.subject.trim(),
            body: templateForm.body,
            type: templateForm.type,
          },
        });
      } else {
        await createTemplate({
          name: templateForm.name.trim(),
          subject: templateForm.subject.trim(),
          body: templateForm.body,
          type: templateForm.type,
          propertyId,
        });
      }
      setTemplateDialogOpen(false);
    } catch {
      // toast handled in hook
    }
  };

  const handleConfirmDeleteTemplate = async () => {
    if (!deleteTemplateTarget) return;
    try {
      await deleteTemplate(deleteTemplateTarget.id);
      setDeleteTemplateTarget(null);
    } catch {
      // toast handled in hook
    }
  };

  const savingFlow = isCreatingFlow || isUpdatingFlow;
  const savingTemplate = isCreatingTemplate || isUpdatingTemplate;

  return (
    <div className="p-6 space-y-6 bg-gray-50 min-h-screen text-gray-900">
      <div className="flex justify-between items-center border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Zap className="w-6 h-6 text-yellow-500" />
            Tự động hóa (Automation)
          </h1>
          <p className="text-gray-500 text-sm mt-1">Cấu hình luồng xử lý và thông báo tự động</p>
        </div>
        <Button
          className="bg-blue-600 hover:bg-blue-700 text-white"
          disabled={!propertyId}
          onClick={activeTab === 'flows' ? openCreateFlow : openCreateTemplate}
        >
          <Plus className="w-4 h-4 mr-2" />
          {activeTab === 'flows' ? 'Tạo quy trình mới' : 'Tạo mẫu email'}
        </Button>
      </div>

      {!propertyId ? (
        <Card className="bg-white border-gray-200">
          <CardContent className="py-12 text-center text-sm text-gray-500">
            Vui lòng chọn khách sạn để quản lý quy trình tự động hóa.
          </CardContent>
        </Card>
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="bg-gray-50 border-gray-200">
            <TabsTrigger value="flows" className="data-[state=active]:bg-gray-100">
              <Zap className="w-4 h-4 mr-2" /> Quy trình tự động
            </TabsTrigger>
            <TabsTrigger value="templates" className="data-[state=active]:bg-gray-100">
              <Mail className="w-4 h-4 mr-2" /> Mẫu thông báo
            </TabsTrigger>
          </TabsList>

          <TabsContent value="flows" className="space-y-4">
            <div className="grid gap-4">
              {isLoadingFlows ? (
                <Skeleton className="h-[200px] w-full bg-gray-100" />
              ) : flows.length === 0 ? (
                <Card className="bg-gray-50 border-gray-200 border-dashed">
                  <CardContent className="py-20 text-center">
                    <Zap className="h-12 w-12 text-gray-300 mx-auto mb-4" />
                    <p className="text-gray-400">Chưa có quy trình tự động nào được thiết lập.</p>
                  </CardContent>
                </Card>
              ) : (
                flows.map((flow) => (
                  <Card key={flow.id} className="bg-white border-gray-200 hover:border-gray-300 transition-colors">
                    <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <div
                          className={`p-3 rounded-full shrink-0 ${
                            flow.isActive ? 'bg-emerald-500/10 text-emerald-500' : 'bg-gray-100 text-gray-400'
                          }`}
                        >
                          <Zap className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="font-semibold text-gray-900">{flow.name}</h3>
                          <p className="text-sm text-gray-500">
                            Khi:{' '}
                            <span className="text-blue-600 font-medium">
                              {TRIGGER_LABELS[flow.triggerEvent] || flow.triggerEvent}
                            </span>{' '}
                            ➜ Làm:{' '}
                            <span className="text-emerald-600 font-medium">
                              {formatFlowActions(flow.actions, templates)}
                            </span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <Badge variant={flow.isActive ? 'success' : 'secondary'}>
                          {flow.isActive ? 'Active' : 'Paused'}
                        </Badge>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-gray-500 hover:text-gray-900"
                          title={flow.isActive ? 'Tạm dừng' : 'Kích hoạt'}
                          disabled={isUpdatingFlow}
                          onClick={() => handleToggleFlow(flow)}
                        >
                          {flow.isActive ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-gray-500 hover:text-blue-600"
                          title="Chỉnh sửa"
                          onClick={() => openEditFlow(flow)}
                        >
                          <Edit2 className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-gray-400 hover:text-red-600"
                          title="Xóa"
                          onClick={() => setDeleteFlowTarget(flow)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </TabsContent>

          <TabsContent value="templates" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {isLoadingTemplates ? (
                <>
                  <Skeleton className="h-[150px] w-full bg-gray-100" />
                  <Skeleton className="h-[150px] w-full bg-gray-100" />
                </>
              ) : templates.length === 0 ? (
                <Card className="col-span-full bg-gray-50 border-gray-200 border-dashed">
                  <CardContent className="py-20 text-center">
                    <Mail className="h-12 w-12 text-gray-300 mx-auto mb-4" />
                    <p className="text-gray-400">Chưa có mẫu email nào.</p>
                  </CardContent>
                </Card>
              ) : (
                templates.map((template) => (
                  <Card
                    key={template.id}
                    className="bg-white border-gray-200 hover:border-gray-300 transition-colors flex flex-col justify-between"
                  >
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg flex justify-between items-start gap-2">
                        <span className="truncate">{template.name}</span>
                        <Mail className="w-4 h-4 text-gray-400 shrink-0 mt-1" />
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <p className="text-sm text-gray-500 line-clamp-2">{template.subject}</p>
                      <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                        <span className="text-[10px] text-gray-400">ID: {template.id.slice(0, 8)}</span>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-blue-600 hover:text-blue-700 p-0 h-auto"
                            onClick={() => openEditTemplate(template)}
                          >
                            Chi tiết
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-gray-400 hover:text-red-600"
                            title="Xóa mẫu email"
                            onClick={() => setDeleteTemplateTarget(template)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </TabsContent>
        </Tabs>
      )}

      {/* Create/Edit Flow Dialog */}
      <Dialog open={flowDialogOpen} onOpenChange={setFlowDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingFlow ? 'Chỉnh sửa quy trình tự động' : 'Tạo quy trình tự động mới'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="flow-name">Tên quy trình</Label>
              <Input
                id="flow-name"
                placeholder="VD: Gửi email xác nhận đặt phòng"
                value={flowForm.name}
                onChange={(e) => setFlowForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Sự kiện kích hoạt (Khi)</Label>
              <Select
                value={flowForm.triggerEvent}
                onValueChange={(v) => setFlowForm((p) => ({ ...p, triggerEvent: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIGGER_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Hành động thực hiện (Làm)</Label>
              <Select
                value={flowForm.actionType}
                onValueChange={(v) => setFlowForm((p) => ({ ...p, actionType: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACTION_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {flowForm.actionType === 'send_email' && templates.length > 0 && (
              <div className="space-y-1.5">
                <Label>Mẫu email sử dụng</Label>
                <Select
                  value={flowForm.templateId || 'none'}
                  onValueChange={(v) =>
                    setFlowForm((p) => ({ ...p, templateId: v === 'none' ? '' : v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn mẫu email" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- Không chọn mẫu --</SelectItem>
                    {templates.map((tpl) => (
                      <SelectItem key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="flow-note">Ghi chú hành động (tùy chọn)</Label>
              <Input
                id="flow-note"
                placeholder="VD: Gửi tới email khách hàng"
                value={flowForm.actionNote}
                onChange={(e) => setFlowForm((p) => ({ ...p, actionNote: e.target.value }))}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <Label htmlFor="flow-active">Kích hoạt ngay</Label>
              <Switch
                id="flow-active"
                checked={flowForm.isActive}
                onCheckedChange={(checked) => setFlowForm((p) => ({ ...p, isActive: checked }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFlowDialogOpen(false)} disabled={savingFlow}>
              Hủy
            </Button>
            <Button onClick={handleSaveFlow} disabled={savingFlow}>
              {savingFlow ? 'Đang lưu...' : editingFlow ? 'Cập nhật' : 'Tạo quy trình'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create/Edit Template Dialog */}
      <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingTemplate ? 'Chi tiết / Chỉnh sửa mẫu email' : 'Tạo mẫu email mới'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="tpl-name">Tên mẫu email</Label>
                <Input
                  id="tpl-name"
                  placeholder="VD: Email chào mừng Check-in"
                  value={templateForm.name}
                  onChange={(e) => setTemplateForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Định dạng</Label>
                <Select
                  value={templateForm.type}
                  onValueChange={(v) => setTemplateForm((p) => ({ ...p, type: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="html">HTML</SelectItem>
                    <SelectItem value="text">Văn bản thuần</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tpl-subject">Tiêu đề email (Subject)</Label>
              <Input
                id="tpl-subject"
                placeholder="VD: Xác nhận đặt phòng tại {{propertyName}}"
                value={templateForm.subject}
                onChange={(e) => setTemplateForm((p) => ({ ...p, subject: e.target.value }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tpl-body">Nội dung</Label>
              <Textarea
                id="tpl-body"
                rows={7}
                placeholder="Nhập nội dung email..."
                value={templateForm.body}
                onChange={(e) => setTemplateForm((p) => ({ ...p, body: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateDialogOpen(false)} disabled={savingTemplate}>
              Hủy
            </Button>
            <Button onClick={handleSaveTemplate} disabled={savingTemplate}>
              {savingTemplate ? 'Đang lưu...' : editingTemplate ? 'Cập nhật' : 'Tạo mẫu'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Flow Confirmation */}
      <AlertDialog open={!!deleteFlowTarget} onOpenChange={(v) => !v && setDeleteFlowTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa quy trình &quot;{deleteFlowTarget?.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              Quy trình tự động này sẽ bị xóa vĩnh viễn và không thể khôi phục.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingFlow}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteFlow}
              disabled={isDeletingFlow}
              className="bg-red-600 hover:bg-red-700"
            >
              {isDeletingFlow ? 'Đang xóa...' : 'Xóa'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Template Confirmation */}
      <AlertDialog
        open={!!deleteTemplateTarget}
        onOpenChange={(v) => !v && setDeleteTemplateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa mẫu email &quot;{deleteTemplateTarget?.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              Mẫu email này sẽ bị xóa vĩnh viễn và không thể khôi phục.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingTemplate}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteTemplate}
              disabled={isDeletingTemplate}
              className="bg-red-600 hover:bg-red-700"
            >
              {isDeletingTemplate ? 'Đang xóa...' : 'Xóa'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
