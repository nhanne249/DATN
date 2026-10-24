import { useQuery } from '@tanstack/react-query';
import { auditLogService, AuditLogParams } from '../services/audit-log.service';
import { useAuthStore } from '@/store/use-auth-store';

export const useAuditLogs = (params: AuditLogParams, enabled = true) => {
    const userId = useAuthStore((st) => st.user?.id);
    return useQuery({
        queryKey: ['audit-logs', userId, params],
        queryFn: () => auditLogService.getLogs(params),
        enabled: enabled && !!userId,
    });
};
