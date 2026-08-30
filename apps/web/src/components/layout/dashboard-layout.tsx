'use client';

import React, { useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Sidebar } from './sidebar';
import { Header } from './header';
import { ChatWidget } from '@/features/ai-chat/components/ChatWidget';
import { cn } from '@/lib/utils';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAuthStore } from '@/store/use-auth-store';
import { canAccessPath, getDefaultPathForRole } from '@/lib/route-access';
import { permissionService } from '@/features/settings/services/permission.service';

const FULL_ACCESS_ROLES = ['admin'];

interface DashboardLayoutProps {
    children: React.ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const router = useRouter();
    const pathname = usePathname();
    const { user, hasHydrated, allowedModules, permissionsMap, setAllowedModules, setPermissionsMap } = useAuthStore();
    const fetchedRef = useRef(false);

    // Fetch allowed modules once on mount for non-full-access roles
    React.useEffect(() => {
        if (!hasHydrated) return;
        if (!user) return;
        if (!user?.role) return;
        if (user.role === 'admin') return;
        if (fetchedRef.current) return;

        permissionService.getMyPermissions().then((permsRes) => {
            fetchedRef.current = true;
            const map: Record<string, string[]> = {};
            const modules: string[] = [];
            for (const item of permsRes.data.permissions) {
                map[item.resourceKey] = item.actions;
                if (item.resourceKey.startsWith('page.') && item.actions.includes('view')) {
                    const moduleKey = item.resourceKey.replace('page.', '');
                    modules.push(moduleKey);
                }
            }
            setPermissionsMap(map);
            setAllowedModules(modules);
        }).catch(() => {
            fetchedRef.current = true;
            // Deny all modules on failure — prevents permission bypass
            setAllowedModules([]);
            setPermissionsMap({});
        });
    }, [hasHydrated, user, setAllowedModules, setPermissionsMap]);

    React.useEffect(() => {
        if (!hasHydrated) return;

        if (!user) {
            router.replace('/login');
            return;
        }

        if (!canAccessPath(user?.role, pathname, allowedModules, permissionsMap)) {
            router.replace(getDefaultPathForRole(user?.role, allowedModules));
        }
    }, [hasHydrated, pathname, user, router, allowedModules, permissionsMap]);

    if (!hasHydrated) {
        return (
            <div className="min-h-screen bg-gray-50" />
        );
    }

    if (!user) {
        return null;
    }

    if (!canAccessPath(user?.role, pathname, allowedModules, permissionsMap)) {
        return null;
    }

    return (
        <TooltipProvider delayDuration={0}>
            <div className="min-h-screen bg-gray-50 text-gray-900">
                <Sidebar
                    collapsed={sidebarCollapsed}
                    onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
                />
                <div
                    className={cn(
                        'transition-all duration-300',
                        sidebarCollapsed ? 'ml-[68px]' : 'ml-[260px]'
                    )}
                >
                    <Header />
                    <main className="p-6">{children}</main>
                </div>
                <ChatWidget />
            </div>
        </TooltipProvider>
    );
}
