import axiosInstance from '@/lib/axios';
import { useAuthStore } from '@/store/use-auth-store';

export type StaffRole =
  | 'hotel_manager'
  | 'front_desk'
  | 'housekeeping'
  | 'maintenance'
  | 'laundry'
  | 'warehouse';

export interface StaffMember {
  id: string;
  username: string | null;
  name: string;
  phone?: string | null;
  role: string;
  customRoleId?: string | null;
  propertyId?: string | null;
  isLocked: boolean;
  createdAt: string;
}

export interface CreateStaffDto {
  username: string;
  name: string;
  password: string;
  customRoleId?: string | null;
  phone?: string;
}

export interface UpdateStaffDto {
  name?: string;
  customRoleId?: string | null;
  phone?: string;
  newPassword?: string;
}

// Admins manage the staff of the property selected in the switcher; for staff accounts the server
// ignores this and always uses their own property.
const propertyScope = () => ({
  params: { propertyId: useAuthStore.getState().activePropertyId || undefined },
});

export const staffService = {
  list: () => axiosInstance.get<StaffMember[]>('/users/internal', propertyScope()),
  create: (dto: CreateStaffDto) => axiosInstance.post<StaffMember>('/users/internal', dto, propertyScope()),
  update: (id: string, dto: UpdateStaffDto) =>
    axiosInstance.patch<StaffMember>(`/users/internal/${id}`, dto, propertyScope()),
  remove: (id: string) => axiosInstance.delete(`/users/internal/${id}`, propertyScope()),
  toggleLock: (id: string) =>
    axiosInstance.post<{ isLocked: boolean }>(`/users/internal/${id}/toggle-lock`, undefined, propertyScope()),
};
