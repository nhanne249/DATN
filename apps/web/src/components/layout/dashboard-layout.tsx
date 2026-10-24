'use client';

import React, { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Sidebar } from './sidebar';
import { Header } from './header';
import { ChatWidget } from '@/features/ai-chat/components/ChatWidget';
import { cn } from '@/lib/utils';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAuthStore } from '@/store/use-auth-store';
import { canAccessPath, getDefaultPathForRole } from '@/lib/route-access';
import { loadMyPermissions } from '@/lib/permissions';
import { useMounted } from '@/lib/use-mounted';

interface DashboardLayoutProps {
    children: React.ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const router = useRouter();
    const pathname = usePathname();
    const mounted = useMounted();
    const { user, hasHydrated, allowedModules, permissionsMap, permissionsLoaded } = useAuthStore();
    // zustand persist rehydrates synchronously on the client, so `hasHydrated` can already be
    // true on the first client render while the server rendered the placeholder. Gating on
    // `mounted` as well keeps the hydration render identical to the server output.
    const ready = mounted && hasHydrated;

    // Fetch permissions once per session for non-full-access roles
    // (skipped when the login page already loaded them).
    React.useEffect(() => {
        if (!ready) return;
        if (!user?.role) return;
        if (user.role === 'admin') return;
        if (permissionsLoaded) return;
        void loadMyPermissions();
    }, [ready, user, permissionsLoaded]);

    React.useEffect(() => {
        if (!ready) return;

        if (!user) {
            router.replace('/login');
            return;
        }

        if (!canAccessPath(user?.role, pathname, allowedModules, permissionsMap)) {
            router.replace(getDefaultPathForRole(user?.role, allowedModules));
        }
    }, [ready, pathname, user, router, allowedModules, permissionsMap]);

    if (!ready) {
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
