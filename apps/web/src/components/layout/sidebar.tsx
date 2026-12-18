'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
    LayoutDashboard,
    Calendar,
    CheckSquare,
    ClipboardList,
    Link2,
    Wallet,
    BarChart3,
    ConciergeBell,
    Bike,
    Hotel,
    Users,
    Globe,
    Settings,
    FileText,
    FileBadge,
    UserCircle,
    HelpCircle,
    ChevronDown,
    PanelLeftClose,
    PanelLeft,
    Wine,
    WashingMachine,
    Package,
    Shield,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuthStore } from '@/store/use-auth-store';
import { canAccessPath } from '@/lib/route-access';

interface SubItem {
    label: string;
    href: string;
}

interface MenuItem {
    label: string;
    icon: React.ElementType;
    href?: string;
    children?: SubItem[];
}

const menuItems: MenuItem[] = [
    {
        label: 'Bảng điều khiển',
        icon: LayoutDashboard,
        href: '/dashboard',
    },
    {
        label: 'Lịch',
        icon: Calendar,
        children: [
            { label: 'Lịch phòng', href: '/dashboard/calendar' },
            { label: 'Lịch dọn phòng', href: '/dashboard/calendar/housekeeping' },
            { label: 'Lịch tháng', href: '/dashboard/calendar/monthly' },
            { label: 'Khách lưu trú', href: '/dashboard/calendar/guests' },
        ],
    },
    {
        label: 'Đặt phòng',
        icon: ClipboardList,
        href: '/dashboard/bookings',
    },
    {
        label: 'Công việc',
        icon: CheckSquare,
        href: '/dashboard/tasks',
    },
    {
        label: 'Quản lý kênh',
        icon: Link2,
        children: [
            { label: 'Hạn chế', href: '/dashboard/channel-manager/restrictions' },
            { label: 'Kênh', href: '/dashboard/channel-manager/channels' },
            { label: 'Tin nhắn', href: '/dashboard/channel-manager/messages' },
            { label: 'Quy tắc phân bổ', href: '/dashboard/channel-manager/allocation' },
            { label: 'Đánh giá', href: '/dashboard/channel-manager/reviews' },
            { label: 'Giá linh hoạt', href: '/dashboard/channel-manager/dynamic-pricing' },
            { label: 'Lịch sử', href: '/dashboard/channel-manager/history' },
        ],
    },
    {
        label: 'Tài chính',
        icon: Wallet,
        children: [
            { label: 'Công nợ', href: '/dashboard/finance/receivables' },
            { label: 'Phiếu thu', href: '/dashboard/finance/receipts' },
            { label: 'Chi phí', href: '/dashboard/finance/expenses' },
            { label: 'Chi phí định kỳ', href: '/dashboard/finance/recurring' },
        ],
    },
    {
        label: 'Báo cáo',
        icon: BarChart3,
        children: [
            { label: 'Doanh thu', href: '/dashboard/reports/revenue' },
            { label: 'Vận hành', href: '/dashboard/reports/operations' },
            { label: 'Thanh toán', href: '/dashboard/reports/payments' },
            { label: 'Dịch vụ', href: '/dashboard/reports/services' },
            { label: 'Hiệu suất', href: '/dashboard/reports/performance' },
            { label: 'Báo cáo tháng', href: '/dashboard/reports/monthly' },
        ],
    },
    {
        label: 'Dịch vụ',
        icon: ConciergeBell,
        href: '/dashboard/services',
    },
    {
        label: 'Minibar',
        icon: Wine,
        href: '/dashboard/minibar',
    },
    {
        label: 'Giặt ủi',
        icon: WashingMachine,
        href: '/dashboard/laundry',
    },
    {
        label: 'Kho hàng',
        icon: Package,
        href: '/dashboard/inventory',
    },
    {
        label: 'Thuê xe',
        icon: Bike,
        href: '/dashboard/rentals',
    },
    {
        label: 'Quản lý phòng',
        icon: Hotel,
        children: [
            { label: 'Danh sách phòng', href: '/dashboard/rooms' },
            { label: 'Thiết kế vật tư', href: '/dashboard/asset-schemas' },
        ],
    },
    {
        label: 'Khách hàng',
        icon: Users,
        href: '/dashboard/customers',
    },
    {
        label: 'Website',
        icon: Globe,
        href: '/dashboard/website',
    },
    {
        label: 'Cài đặt',
        icon: Settings,
        children: [
            { label: 'Chung', href: '/dashboard/settings' },
            { label: 'Thông tin', href: '/dashboard/settings/info' },
            { label: 'Người dùng', href: '/dashboard/settings/users' },
            { label: 'Tự động hóa', href: '/dashboard/settings/automation' },
            { label: 'Phân quyền vai trò', href: '/dashboard/settings/permissions' },
            { label: 'Quản lý quyền', href: '/dashboard/settings/permission-management' },
            { label: 'Quản lý nhãn', href: '/dashboard/settings/labels' },
            { label: 'Phân loại', href: '/dashboard/settings/categories' },
            { label: 'Nguồn', href: '/dashboard/settings/sources' },
            { label: 'PT Thanh toán', href: '/dashboard/settings/payment-methods' },
            { label: 'TK Ngân hàng', href: '/dashboard/settings/bank-accounts' },
            { label: 'Mẫu in ấn', href: '/dashboard/settings/templates' },
            { label: 'Nhật ký hệ thống', href: '/dashboard/audit-logs' },
        ],
    },
    {
        label: 'Hóa đơn',
        icon: FileText,
        href: '/dashboard/invoices',
    },
    {
        label: 'Hóa đơn điện tử',
        icon: FileBadge,
        href: '/dashboard/e-invoices',
    },
    {
        label: 'Tài khoản',
        icon: UserCircle,
        href: '/dashboard/account',
    },
    {
        label: 'Trợ giúp',
        icon: HelpCircle,
        href: '/dashboard/help',
    },
];

interface SidebarProps {
    collapsed: boolean;
    onToggle: () => void;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
    const pathname = usePathname();
    const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
    const { user, allowedModules, permissionsMap } = useAuthStore();
    const isAdmin = user?.role === 'admin';

    const adminMenuItems: MenuItem[] = React.useMemo(() => [
        {
            label: 'Quản lý hệ thống',
            icon: Shield,
            children: [
                { label: 'Khách sạn & Duyệt', href: '/dashboard/admin/properties' },
                { label: 'Người dùng', href: '/dashboard/admin/users' },
            ],
        },
    ], []);

    const visibleMenuItems = React.useMemo(() => {
        return menuItems
            .map((item) => {
                if (item.href) {
                    return canAccessPath(user?.role, item.href, allowedModules, permissionsMap) ? item : null;
                }

                if (!item.children?.length) {
                    return item;
                }

                const children = item.children.filter((child) =>
                    canAccessPath(user?.role, child.href, allowedModules, permissionsMap)
                );
                if (!children.length) {
                    return null;
                }

                return {
                    ...item,
                    children,
                };
            })
            .filter(Boolean) as MenuItem[];
    }, [user?.role, allowedModules, permissionsMap]);

    const toggleGroup = (label: string) => {
        setExpandedGroups((prev) =>
            prev.includes(label) ? prev.filter((g) => g !== label) : [...prev, label]
        );
    };

    const isActive = (href?: string) => {
        if (!href) return false;
        if (href === '/dashboard') return pathname === '/dashboard';
        return pathname.startsWith(href);
    };

    const isGroupActive = (item: MenuItem) => {
        return item.children?.some((child) => pathname.startsWith(child.href));
    };

    return (
        <aside
            className={cn(
                'fixed left-0 top-0 z-40 h-screen border-r border-gray-200 bg-white transition-all duration-300 flex flex-col',
                collapsed ? 'w-[68px]' : 'w-[260px]'
            )}
        >
            {/* Logo */}
            <div className="flex h-16 items-center justify-between border-b border-slate-200/80 px-4">
                {!collapsed && (
                    <Link href="/dashboard" className="flex items-center gap-2.5 group">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1E3A8A] shadow-xs transition-transform duration-200 group-hover:scale-105">
                            <span className="text-xs font-bold tracking-tight text-white">HT</span>
                        </div>
                        <div className="flex flex-col leading-tight">
                            <span className="text-base font-bold tracking-tight text-slate-900">HTsys</span>
                            <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">HotelPro PMS</span>
                        </div>
                    </Link>
                )}
                <button
                    onClick={onToggle}
                    aria-label={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#1E3A8A] transition-colors"
                >
                    {collapsed ? <PanelLeft size={18} /> : <PanelLeftClose size={18} />}
                </button>
            </div>

            {/* Menu */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 py-4 pb-24">
                <nav className="flex flex-col gap-1">
                    {visibleMenuItems.map((item) => {
                        const Icon = item.icon;
                        const hasChildren = !!item.children;
                        const active = hasChildren ? isGroupActive(item) : isActive(item.href);
                        const expanded = expandedGroups.includes(item.label) || (hasChildren && active);

                        if (collapsed) {
                            return (
                                <Tooltip key={item.label} delayDuration={0}>
                                    <TooltipTrigger asChild>
                                        {hasChildren ? (
                                            <button
                                                type="button"
                                                aria-label={item.label}
                                                onClick={() => {
                                                    onToggle();
                                                    setExpandedGroups((prev) =>
                                                        prev.includes(item.label) ? prev : [...prev, item.label]
                                                    );
                                                }}
                                                className={cn(
                                                    'flex h-10 w-10 items-center justify-center rounded-lg mx-auto transition-colors',
                                                    active
                                                        ? 'bg-blue-600/20 text-blue-400'
                                                        : 'text-gray-500 hover:bg-gray-100 hover:text-blue-700'
                                                )}
                                            >
                                                <Icon size={20} />
                                            </button>
                                        ) : (
                                            <Link
                                                href={item.href!}
                                                className={cn(
                                                    'flex h-10 w-10 items-center justify-center rounded-lg mx-auto transition-colors',
                                                    active
                                                        ? 'bg-blue-600/20 text-blue-400'
                                                        : 'text-gray-500 hover:bg-gray-100 hover:text-blue-700'
                                                )}
                                            >
                                                <Icon size={20} />
                                            </Link>
                                        )}
                                    </TooltipTrigger>
                                    <TooltipContent side="right" className="bg-gray-800 text-white border-gray-700">
                                        {item.label}
                                    </TooltipContent>
                                </Tooltip>
                            );
                        }

                        return (
                            <div key={item.label}>
                                {hasChildren ? (
                                    <button
                                        onClick={() => toggleGroup(item.label)}
                                        className={cn(
                                            'flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                                            active
                                                ? 'bg-[#1E3A8A]/10 text-[#1E3A8A] font-semibold'
                                                : 'text-slate-600 hover:bg-slate-100 hover:text-[#1E3A8A]'
                                        )}
                                    >
                                        <Icon size={20} />
                                        <span className="flex-1 text-left">{item.label}</span>
                                        <ChevronDown
                                            size={16}
                                            className={cn(
                                                'transition-transform duration-200',
                                                expanded ? 'rotate-180' : ''
                                            )}
                                        />
                                    </button>
                                ) : (
                                    <Link
                                        href={item.href!}
                                        className={cn(
                                            'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                                            active
                                                ? 'bg-[#1E3A8A]/10 text-[#1E3A8A] font-semibold'
                                                : 'text-slate-600 hover:bg-slate-100 hover:text-[#1E3A8A]'
                                        )}
                                    >
                                        <Icon size={20} />
                                        <span>{item.label}</span>
                                    </Link>
                                )}

                                {/* Sub-items */}
                                {hasChildren && expanded && (
                                    <div className="ml-5 mt-1 flex flex-col gap-0.5 border-l border-gray-200 pl-4">
                                        {item.children!.map((child) => (
                                            <Link
                                                key={child.href}
                                                href={child.href}
                                                className={cn(
                                                    'rounded-md px-3 py-2 text-sm transition-colors',
                                                    pathname === child.href
                                                        ? 'bg-[#1E3A8A]/10 text-[#1E3A8A] font-semibold'
                                                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                                )}
                                            >
                                                {child.label}
                                            </Link>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </nav>

                {/* Admin section — only for super admin */}
                {isAdmin && (
                    <>
                        <div className="my-3 border-t border-gray-200" />
                        {!collapsed && (
                            <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                                Quản trị hệ thống
                            </p>
                        )}
                        <nav className="flex flex-col gap-1">
                            {adminMenuItems.map((item) => {
                                const Icon = item.icon;
                                const hasChildren = !!item.children;
                                const active = hasChildren
                                    ? item.children?.some((c) => pathname.startsWith(c.href))
                                    : pathname.startsWith(item.href ?? '');
                                const expanded = expandedGroups.includes(item.label) || (hasChildren && active);

                                if (collapsed) {
                                    return (
                                        <Tooltip key={item.label} delayDuration={0}>
                                            <TooltipTrigger asChild>
                                                <button
                                                    type="button"
                                                    aria-label={item.label}
                                                    onClick={() => {
                                                        onToggle();
                                                        if (hasChildren) {
                                                            setExpandedGroups((prev) =>
                                                                prev.includes(item.label) ? prev : [...prev, item.label]
                                                            );
                                                        }
                                                    }}
                                                    className={cn(
                                                        'flex h-10 w-10 items-center justify-center rounded-lg mx-auto transition-colors',
                                                        active
                                                            ? 'bg-violet-600/20 text-violet-400'
                                                            : 'text-gray-500 hover:bg-violet-50 hover:text-violet-600'
                                                    )}
                                                >
                                                    <Icon size={20} />
                                                </button>
                                            </TooltipTrigger>
                                            <TooltipContent side="right" className="bg-gray-800 text-white border-gray-700">
                                                {item.label}
                                            </TooltipContent>
                                        </Tooltip>
                                    );
                                }

                                return (
                                    <div key={item.label}>
                                        {hasChildren ? (
                                            <button
                                                onClick={() => toggleGroup(item.label)}
                                                className={cn(
                                                    'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                                                    active
                                                        ? 'bg-violet-600/10 text-violet-500'
                                                        : 'text-gray-500 hover:bg-violet-50/50 hover:text-violet-600'
                                                )}
                                            >
                                                <Icon size={20} />
                                                <span className="flex-1 text-left">{item.label}</span>
                                                <ChevronDown
                                                    size={16}
                                                    className={cn(
                                                        'transition-transform duration-200',
                                                        expanded ? 'rotate-180' : ''
                                                    )}
                                                />
                                            </button>
                                        ) : (
                                            <Link
                                                href={item.href!}
                                                className={cn(
                                                    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                                                    active
                                                        ? 'bg-violet-600/10 text-violet-500'
                                                        : 'text-gray-500 hover:bg-violet-50/50 hover:text-violet-600'
                                                )}
                                            >
                                                <Icon size={20} />
                                                <span>{item.label}</span>
                                            </Link>
                                        )}
                                        {hasChildren && expanded && (
                                            <div className="ml-5 mt-1 flex flex-col gap-0.5 border-l border-violet-100 pl-4">
                                                {item.children!.map((child) => (
                                                    <Link
                                                        key={child.href}
                                                        href={child.href}
                                                        className={cn(
                                                            'rounded-md px-3 py-2 text-sm transition-colors',
                                                            pathname.startsWith(child.href)
                                                                ? 'bg-violet-600/10 text-violet-500 font-medium'
                                                                : 'text-gray-400 hover:bg-violet-50/30 hover:text-violet-500'
                                                        )}
                                                    >
                                                        {child.label}
                                                    </Link>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </nav>
                    </>
                )}
            </div>

            {/* Footer */}
            {!collapsed && (
                <div className="border-t border-gray-200 px-4 py-3">
                    <p className="text-xs text-gray-400">HTsys PMS v1.0</p>
                </div>
            )}
        </aside>
    );
}
