'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { adminService, PropertyRecord } from '@/features/admin/services/admin.service';
import { Building2, CheckCircle, XCircle, PauseCircle, PlayCircle, Trash2, RefreshCw, Search, Filter } from 'lucide-react';
import { toast } from 'sonner';

const STATUS_CONFIG = {
  pending: { label: 'Chờ duyệt', color: 'bg-amber-100 text-amber-700 border-amber-200' },
  active: { label: 'Hoạt động', color: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  suspended: { label: 'Đình chỉ', color: 'bg-red-100 text-red-700 border-red-200' },
  rejected: { label: 'Từ chối', color: 'bg-gray-100 text-gray-600 border-gray-200' },
} as const;

type StatusFilter = 'all' | 'pending' | 'active' | 'suspended' | 'rejected';

export default function AdminPropertiesPage() {
  const [properties, setProperties] = useState<PropertyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');

  const fetchProperties = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminService.getProperties(filter === 'all' ? undefined : filter);
      setProperties(res.data);
    } catch {
      toast.error('Không thể tải danh sách khách sạn');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    fetchProperties();
  }, [fetchProperties]);

  const handleAction = async (
    id: string,
    action: 'approve' | 'reject' | 'suspend' | 'restore' | 'delete',
  ) => {
    if (action === 'delete') {
      if (!confirm('Bạn có chắc muốn xóa vĩnh viễn khách sạn này? Hành động không thể hoàn tác.')) return;
    }
    setActionLoading(id + action);
    try {
      switch (action) {
        case 'approve': await adminService.approveProperty(id); toast.success('Đã duyệt khách sạn'); break;
        case 'reject': await adminService.rejectProperty(id); toast.success('Đã từ chối đăng ký'); break;
        case 'suspend': await adminService.suspendProperty(id); toast.success('Đã đình chỉ khách sạn'); break;
        case 'restore': await adminService.restoreProperty(id); toast.success('Đã khôi phục khách sạn'); break;
        case 'delete': await adminService.deleteProperty(id); toast.success('Đã xóa khách sạn'); break;
      }
      await fetchProperties();
    } catch (e: any) {
      toast.error(e?.message || 'Có lỗi xảy ra');
    } finally {
      setActionLoading(null);
    }
  };

  const filtered = properties.filter((p) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.slug?.toLowerCase().includes(q) ||
      p.manager?.name.toLowerCase().includes(q) ||
      p.manager?.username?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Building2 className="text-violet-600" size={26} />
            Quản lý Khách sạn
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">Duyệt đăng ký và quản lý trạng thái các khách sạn</p>
        </div>
        <button
          onClick={fetchProperties}
          className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
        >
          <RefreshCw size={15} />
          Làm mới
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input
            type="text"
            placeholder="Tìm kiếm tên, slug, manager..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-gray-200 bg-white pl-9 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-400"
          />
        </div>
        {/* Status filter */}
        <div className="flex items-center gap-2 flex-wrap">
          {(['all', 'pending', 'active', 'suspended', 'rejected'] as StatusFilter[]).map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium border transition-colors ${
                filter === s
                  ? 'bg-violet-600 text-white border-violet-600'
                  : 'bg-white text-gray-600 border-gray-200 hover:border-violet-300'
              }`}
            >
              {s === 'all' ? 'Tất cả' : STATUS_CONFIG[s].label}
            </button>
          ))}
        </div>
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
            <Building2 size={40} className="mb-3 opacity-30" />
            <p className="text-sm">Không có khách sạn nào</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Khách sạn</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Manager</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Trạng thái</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-600">Ngày đăng ký</th>
                  <th className="text-right px-5 py-3 font-semibold text-gray-600">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((p) => {
                  const statusCfg = STATUS_CONFIG[p.status] ?? STATUS_CONFIG.pending;
                  return (
                    <tr key={p.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-5 py-4">
                        <p className="font-medium text-gray-900">{p.name}</p>
                        <p className="text-xs text-gray-400 font-mono mt-0.5">{p.slug}</p>
                      </td>
                      <td className="px-5 py-4">
                        {p.manager ? (
                          <div>
                            <p className="font-medium text-gray-800">{p.manager.name}</p>
                            <p className="text-xs text-gray-400 mt-0.5">@{p.manager.username} · {p.manager.phone ?? '—'}</p>
                            {p.manager.isLocked && (
                              <span className="mt-1 inline-block text-[10px] font-medium bg-red-50 text-red-500 border border-red-100 rounded-full px-2 py-0.5">
                                Bị khoá
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium ${statusCfg.color}`}>
                          {statusCfg.label}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-gray-500 text-xs">
                        {new Date(p.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {p.status === 'pending' && (
                            <>
                              <ActionButton
                                label="Duyệt"
                                icon={<CheckCircle size={14} />}
                                color="emerald"
                                loading={actionLoading === p.id + 'approve'}
                                onClick={() => handleAction(p.id, 'approve')}
                              />
                              <ActionButton
                                label="Từ chối"
                                icon={<XCircle size={14} />}
                                color="red"
                                loading={actionLoading === p.id + 'reject'}
                                onClick={() => handleAction(p.id, 'reject')}
                              />
                            </>
                          )}
                          {p.status === 'active' && (
                            <ActionButton
                              label="Đình chỉ"
                              icon={<PauseCircle size={14} />}
                              color="amber"
                              loading={actionLoading === p.id + 'suspend'}
                              onClick={() => handleAction(p.id, 'suspend')}
                            />
                          )}
                          {(p.status === 'suspended' || p.status === 'rejected') && (
                            <ActionButton
                              label="Khôi phục"
                              icon={<PlayCircle size={14} />}
                              color="violet"
                              loading={actionLoading === p.id + 'restore'}
                              onClick={() => handleAction(p.id, 'restore')}
                            />
                          )}
                          <ActionButton
                            label="Xóa"
                            icon={<Trash2 size={14} />}
                            color="gray"
                            loading={actionLoading === p.id + 'delete'}
                            onClick={() => handleAction(p.id, 'delete')}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-gray-400 text-right">{filtered.length} khách sạn</p>
    </div>
  );
}

function ActionButton({
  label,
  icon,
  color,
  loading,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  color: 'emerald' | 'red' | 'amber' | 'violet' | 'gray';
  loading: boolean;
  onClick: () => void;
}) {
  const colors = {
    emerald: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200',
    red: 'bg-red-50 text-red-600 hover:bg-red-100 border-red-200',
    amber: 'bg-amber-50 text-amber-700 hover:bg-amber-100 border-amber-200',
    violet: 'bg-violet-50 text-violet-600 hover:bg-violet-100 border-violet-200',
    gray: 'bg-gray-50 text-gray-600 hover:bg-gray-100 border-gray-200',
  };
  return (
    <button
      onClick={onClick}
      disabled={loading}
      title={label}
      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${colors[color]}`}
    >
      {loading ? <RefreshCw size={12} className="animate-spin" /> : icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
