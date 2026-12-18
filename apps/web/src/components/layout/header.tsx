'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Hotel } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useAuthStore } from '@/store/use-auth-store';
import { authService } from '@/features/auth/services/auth.service';
import { adminService } from '@/features/admin/services/admin.service';
import { clearClientSession } from '@/lib/session';
import { useMounted } from '@/lib/use-mounted';
import { toast } from 'sonner';

export function Header() {
    const mounted = useMounted();
    const router = useRouter();
    const { user, activePropertyId, setActivePropertyId } = useAuthStore();
    const isAdmin = user?.role === 'admin';

    // Load properties for admin selector
    const { data: properties = [] } = useQuery({
        queryKey: ['admin', 'properties', 'active', user?.id],
        queryFn: () =>
            adminService.getProperties('active').then((res) =>
                (res.data || []).map((p: any) => ({ id: p.id as string, name: p.name as string })),
            ),
        enabled: isAdmin && mounted,
    });

    // Auto-select first property if none selected
    useEffect(() => {
        if (isAdmin && properties.length > 0 && !activePropertyId) {
            setActivePropertyId(properties[0].id);
        }
    }, [isAdmin, properties, activePropertyId, setActivePropertyId]);

    const handleLogout = async () => {
        try {
            // Ends the server session and clears the auth cookies (works with only the refresh cookie).
            await authService.logout();
        } catch {
            // Ignore API errors and still clear local state.
        } finally {
            clearClientSession();
            toast.success('Đã đăng xuất');
            router.replace('/login');
        }
    };

    if (!mounted) {
        return (
            <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/90 backdrop-blur-md px-6">
                <div className="flex-1" />
            </header>
        );
    }

    return (
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/90 backdrop-blur-md px-6">
            <div className="flex-1" />

            <div className="flex items-center gap-2">
                {/* Admin property selector */}
                {isAdmin && properties.length > 0 && (
                    <div className="flex items-center gap-2 mr-2">
                        <Hotel size={14} className="text-gray-400" />
                        <Select
                            value={activePropertyId || ''}
                            onValueChange={(val) => setActivePropertyId(val)}
                        >
                            <SelectTrigger className="h-9 w-56 border-gray-200 bg-gray-50 text-sm text-gray-700">
                                <SelectValue placeholder="Chọn khách sạn" />
                            </SelectTrigger>
                            <SelectContent>
                                {properties.map((p) => (
                                    <SelectItem key={p.id} value={p.id}>
                                        {p.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-slate-100 transition-colors">
                            <Avatar className="h-8 w-8">
                                <AvatarFallback className="bg-[#1E3A8A] text-white text-xs font-semibold">
                                    {(user?.name || 'Admin').slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                            </Avatar>
                            <div className="hidden md:flex flex-col items-start">
                                <span className="text-sm font-semibold text-slate-900">{user?.name || 'Admin'}</span>
                                <span className="text-xs text-slate-500">{user?.role || 'hotel'}</span>
                            </div>
                            <ChevronDown size={14} className="text-slate-500 hidden md:block" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="end"
                        className="w-48 bg-gray-50 border-gray-200 text-gray-600"
                    >
                        <DropdownMenuItem
                            className="hover:bg-gray-100 cursor-pointer"
                            onClick={() => router.push('/dashboard/account')}
                        >
                            Tài khoản
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            className="hover:bg-gray-100 cursor-pointer"
                            onClick={() => router.push('/dashboard/settings')}
                        >
                            Cài đặt
                        </DropdownMenuItem>
                        <DropdownMenuSeparator className="bg-gray-100" />
                        <DropdownMenuItem
                            className="hover:bg-gray-100 cursor-pointer text-red-400"
                            onClick={handleLogout}
                        >
                            Đăng xuất
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </header>
    );
}
