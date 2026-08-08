import axiosInstance from '@/lib/axios';

export interface PropertyRecord {
  id: string;
  name: string;
  slug: string | null;
  status: 'pending' | 'active' | 'suspended' | 'rejected';
  createdAt: string;
  manager?: {
    id: string;
    name: string;
    username: string | null;
    phone: string | null;
    email: string | null;
    isLocked: boolean;
    createdAt: string;
  };
}

export interface UserRecord {
  id: string;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  isLocked: boolean;
  failCount: number;
  createdAt: string;
  propertyId: string | null;
  property?: {
    id: string;
    name: string;
    slug: string | null;
    status: string;
  };
}

export interface AdminStats {
  total: number;
  pending: number;
  active: number;
  suspended: number;
  rejected: number;
}

export const adminService = {
  getStats: () => axiosInstance.get<AdminStats>('/admin/stats'),

  // Properties
  getProperties: (status?: string) =>
    axiosInstance.get<PropertyRecord[]>(`/admin/properties${status ? `?status=${status}` : ''}`),

  approveProperty: (id: string) =>
    axiosInstance.patch<{ success: boolean; status: string }>(`/admin/properties/${id}/approve`, {}),

  rejectProperty: (id: string) =>
    axiosInstance.patch<{ success: boolean; status: string }>(`/admin/properties/${id}/reject`, {}),

  suspendProperty: (id: string) =>
    axiosInstance.patch<{ success: boolean; status: string }>(`/admin/properties/${id}/suspend`, {}),

  restoreProperty: (id: string) =>
    axiosInstance.patch<{ success: boolean; status: string }>(`/admin/properties/${id}/restore`, {}),

  deleteProperty: (id: string) =>
    axiosInstance.delete<{ success: boolean }>(`/admin/properties/${id}`),

  // Users
  getUsers: () => axiosInstance.get<UserRecord[]>('/admin/users'),

  toggleUserLock: (id: string) =>
    axiosInstance.patch<{ isLocked: boolean }>(`/admin/users/${id}/toggle-lock`, {}),
};
