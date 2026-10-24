import axiosInstance from '@/lib/axios';

export interface CustomRole {
  id: string;
  propertyId: string;
  name: string;
  baseRole: string;
  modules: string[];
  createdAt: string;
}

export const permissionService = {
  getMyPermissions: () =>
    axiosInstance.get<{ role: string; permissions: { resourceKey: string; actions: string[] }[] }>('/permissions/me'),

  // Custom roles
  getCustomRoles: (propertyId?: string) => axiosInstance.get<CustomRole[]>('/permissions/custom-roles', { params: propertyId ? { propertyId } : {} }),
  createCustomRole: (data: { name: string; baseRole: string; modules: string[] }) =>
    axiosInstance.post<CustomRole>('/permissions/custom-roles', data),
  updateCustomRole: (id: string, data: { name?: string; baseRole?: string; modules?: string[] }) =>
    axiosInstance.patch<CustomRole>(`/permissions/custom-roles/${id}`, data),
  deleteCustomRole: (id: string) => axiosInstance.delete(`/permissions/custom-roles/${id}`),
};
