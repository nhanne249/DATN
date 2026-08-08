'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { adminService, UserRecord } from '@/features/admin/services/admin.service';
import { Users, Lock, Unlock, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Super Admin',
  internal_user: 'Nhân viên',
  customer: 'Khách hàng',
  hotel_owner: 'Chủ khách sạn',
  hotel_manager: 'Quản lý',
  front_desk: 'Lễ tân',
  housekeeping: 'Buồng phòng',
  maintenance: 'Bảo trì',
  laundry: 'Giặt ủi',
  warehouse: 'Kho',
};

const ROLE_COLORS: Record<string, string> = {
  admin: 'bg-violet-100 text-violet-700 border-violet-200',
  internal_user: 'bg-blue-100 text-blue-700 border-blue-200',
  customer: 'bg-gray-100 text-gray-600 border-gray-200',
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [lockLoading, setLockLoading] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminService.getUsers();
      setUsers(res.data);
    } catch {
      toast.error('Không thể tải danh sách người dùng');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleToggleLock = async (userId: string) => {
    setLockLoading(userId);
    try {
      const res = await adminService.toggleUserLock(userId);
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, isLocked: res.data.isLocked } : u))
      );
      toast.success(res.data.isLocked ? 'Đã khoá tài khoản' : 'Đã mở khoá tài khoản');
    } catch (e: any) {
      toast.error(e?.message || 'Có lỗi xảy ra');
    } finally {
      setLockLoading(null);
    }
  };

  const uniqueRoles = Array.from(new Set(users.map((u) => u.role)));

  const filtered = users.filter((u) => {
    const matchRole = roleFilter === 'all' || u.role === roleFilter;
    if (!matchRole) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      u.name.toLowerCase().includes(q) ||
      u.username?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q) ||
      u.phone?.toLowerCase().includes(q) ||
      u.property?.name.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Users className="text-violet-600" size={26} />
            Quản lý Người dùng
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">Xem và quản lý tất cả tài khoản trong hệ thống</p>
        </div>
        <button
          onClick={fetchUsers}
          className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
        >
          <RefreshCw size={15} />
          Làm mới
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input
            type="text"
            placeholder="Tìm kiếm tên, username, email, SĐT, khách sạn..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-gray-200 bg-white pl-9 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-400"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-600 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
        >
          <option value="all">Tất cả vai trò</option>
          {uniqueRoles.map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r] ?? r}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-gray-400">
            <RefreshCw className="animate-spin mr-2" size={18} />
            Đang tải...
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-gray-400">
            <Users size={40} className="mb-3 opacity-30" />
            <p className="text-sm">Không có người dùng nào</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Người dùng</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Vai trò</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Khách sạn</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Trạng thái</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Ngày tạo</th>
                  <th className="text-right px-5 py-3 font-semibold text-gray-600">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((u) => {
                  const roleColor = ROLE_COLORS[u.role] ?? 'bg-gray-100 text-gray-600 border-gray-200';
                  return (
                    <tr key={u.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-5 py-4">
                        <p className="font-medium text-gray-900">{u.name}</p>
                        <div className="flex flex-col mt-0.5">
                          {u.username && <p className="text-xs text-gray-400">@{u.username}</p>}
                          {u.email && <p className="text-xs text-gray-400">{u.email}</p>}
                          {u.phone && <p className="text-xs text-gray-400">{u.phone}</p>}
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium ${roleColor}`}>
                          {ROLE_LABELS[u.role] ?? u.role}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        {u.property ? (
                          <div>
                            <p className="text-gray-800 font-medium">{u.property.name}</p>
                            <p className="text-xs text-gray-400 font-mono">{u.property.slug}</p>
                          </div>
                        ) : (
                          <span className="text-gray-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        {u.isLocked ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-100 text-red-600 text-xs font-medium px-2.5 py-1">
                            <Lock size={11} /> Bị khoá
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-100 text-emerald-700 text-xs font-medium px-2.5 py-1">
                            <Unlock size={11} /> Hoạt động
                          </span>
                        )}
                        {u.failCount > 0 && (
                          <p className="text-[10px] text-amber-500 mt-0.5">{u.failCount} lần thất bại</p>
                        )}
                      </td>
                      <td className="px-5 py-4 text-gray-500 text-xs">
                        {new Date(u.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {u.role !== 'admin' && (
                          <button
                            onClick={() => handleToggleLock(u.id)}
                            disabled={lockLoading === u.id}
                            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ml-auto ${
                              u.isLocked
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                            }`}
                          >
                            {lockLoading === u.id ? (
                              <RefreshCw size={12} className="animate-spin" />
                            ) : u.isLocked ? (
                              <Unlock size={13} />
                            ) : (
                              <Lock size={13} />
                            )}
                            {u.isLocked ? 'Mở khoá' : 'Khoá'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-gray-400 text-right">{filtered.length} người dùng</p>
    </div>
  );
}
