import axiosInstance from '@/lib/axios';

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  type?: string;
  propertyId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AutomationAction {
  type: string;
  templateId?: string;
  note?: string;
  [key: string]: unknown;
}

export interface AutomationFlow {
  id: string;
  name: string;
  triggerEvent: string;
  conditions: Record<string, unknown>;
  actions: AutomationAction[];
  isActive: boolean;
  propertyId: string;
  createdAt: string;
  updatedAt?: string;
}

export const automationService = {
  getTemplates: (propertyId: string) =>
    axiosInstance.get<EmailTemplate[]>(`/automation/templates?propertyId=${propertyId}`),

  createTemplate: (data: Partial<EmailTemplate>) =>
    axiosInstance.post<EmailTemplate>('/automation/templates', data),

  updateTemplate: (id: string, data: Partial<EmailTemplate>, propertyId?: string) =>
    axiosInstance.patch<EmailTemplate>(`/automation/templates/${id}`, data, {
      params: propertyId ? { propertyId } : undefined,
    }),

  deleteTemplate: (id: string, propertyId?: string) =>
    axiosInstance.delete(`/automation/templates/${id}`, {
      params: propertyId ? { propertyId } : undefined,
    }),

  getFlows: (propertyId: string) =>
    axiosInstance.get<AutomationFlow[]>(`/automation/flows?propertyId=${propertyId}`),

  createFlow: (data: Partial<AutomationFlow>) =>
    axiosInstance.post<AutomationFlow>('/automation/flows', data),

  updateFlow: (id: string, data: Partial<AutomationFlow>, propertyId?: string) =>
    axiosInstance.patch<AutomationFlow>(`/automation/flows/${id}`, data, {
      params: propertyId ? { propertyId } : undefined,
    }),

  deleteFlow: (id: string, propertyId?: string) =>
    axiosInstance.delete(`/automation/flows/${id}`, {
      params: propertyId ? { propertyId } : undefined,
    }),
};
