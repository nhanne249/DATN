import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { automationService, EmailTemplate, AutomationFlow } from '../services/automation.service';
import { toast } from 'sonner';

export const useAutomation = (propertyId: string) => {
  const queryClient = useQueryClient();

  const templatesQuery = useQuery({
    queryKey: ['automation-templates', propertyId],
    queryFn: () => automationService.getTemplates(propertyId).then(res => res.data),
    enabled: !!propertyId,
  });

  const flowsQuery = useQuery({
    queryKey: ['automation-flows', propertyId],
    queryFn: () => automationService.getFlows(propertyId).then(res => res.data),
    enabled: !!propertyId,
  });

  const createTemplateMutation = useMutation({
    mutationFn: (data: Partial<EmailTemplate>) => automationService.createTemplate(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automation-templates', propertyId] });
      toast.success('Đã tạo mẫu email thành công!');
    },
    onError: (error: any) => {
      toast.error(`Lỗi: ${error.message}`);
    },
  });

  const updateTemplateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<EmailTemplate> }) =>
      automationService.updateTemplate(id, data, propertyId || undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automation-templates', propertyId] });
      toast.success('Đã cập nhật mẫu email thành công!');
    },
    onError: (error: any) => {
      toast.error(`Lỗi: ${error.message}`);
    },
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: (id: string) => automationService.deleteTemplate(id, propertyId || undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automation-templates', propertyId] });
      toast.success('Đã xóa mẫu email!');
    },
    onError: (error: any) => {
      toast.error(`Lỗi: ${error.message}`);
    },
  });

  const createFlowMutation = useMutation({
    mutationFn: (data: Partial<AutomationFlow>) => automationService.createFlow(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automation-flows', propertyId] });
      toast.success('Đã tạo quy trình tự động thành công!');
    },
    onError: (error: any) => {
      toast.error(`Lỗi: ${error.message}`);
    },
  });

  const updateFlowMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<AutomationFlow> }) =>
      automationService.updateFlow(id, data, propertyId || undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automation-flows', propertyId] });
      toast.success('Đã cập nhật quy trình tự động!');
    },
    onError: (error: any) => {
      toast.error(`Lỗi: ${error.message}`);
    },
  });

  const deleteFlowMutation = useMutation({
    mutationFn: (id: string) => automationService.deleteFlow(id, propertyId || undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['automation-flows', propertyId] });
      toast.success('Đã xóa quy trình tự động!');
    },
    onError: (error: any) => {
      toast.error(`Lỗi: ${error.message}`);
    },
  });

  return {
    templates: templatesQuery.data || [],
    isLoadingTemplates: templatesQuery.isLoading,
    flows: flowsQuery.data || [],
    isLoadingFlows: flowsQuery.isLoading,
    createTemplate: createTemplateMutation.mutateAsync,
    updateTemplate: updateTemplateMutation.mutateAsync,
    deleteTemplate: deleteTemplateMutation.mutateAsync,
    createFlow: createFlowMutation.mutateAsync,
    updateFlow: updateFlowMutation.mutateAsync,
    deleteFlow: deleteFlowMutation.mutateAsync,
    isCreatingTemplate: createTemplateMutation.isPending,
    isUpdatingTemplate: updateTemplateMutation.isPending,
    isDeletingTemplate: deleteTemplateMutation.isPending,
    isCreatingFlow: createFlowMutation.isPending,
    isUpdatingFlow: updateFlowMutation.isPending,
    isDeletingFlow: deleteFlowMutation.isPending,
  };
};
