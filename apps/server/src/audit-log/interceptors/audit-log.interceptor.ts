import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuditLogService } from '../audit-log.service';
import { AUDIT_LOG_ACTION_KEY } from '../decorators/audit-log.decorator';
import { RequestWithUser } from '../../common/interfaces/request-with-user.interface';
import { Request } from 'express';

// Keys are matched case-insensitively at any depth: password, newPassword, refreshToken,
// twoFactorSecret, apiKey, otpCode, ... are redacted; keys like bookingCode or passport are not.
const SENSITIVE_KEY_PATTERN = /password|passwd|passphrase|secret|token|api[_-]?key|credential/i;
const SENSITIVE_WORDS = new Set(['pass', 'otp', 'pin', 'cvv', 'creditcard', 'cardnumber']);
const MAX_DEPTH = 10;

function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_KEY_PATTERN.test(key)) return true;
  if (SENSITIVE_WORDS.has(key.toLowerCase())) return true;
  // camelCase / snake_case / kebab-case words, e.g. otpCode, user_pin
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_.-]+/);
  return words.some((word) => SENSITIVE_WORDS.has(word.toLowerCase()));
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (value && typeof value === 'object' && !(value instanceof Date) && !Buffer.isBuffer(value)) {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      result[k] = isSensitiveKey(k) ? '[REDACTED]' : redact(v, depth + 1);
    }
    return result;
  }
  return value;
}

function sanitizeBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object') return {};
  if (Array.isArray(body)) return { items: redact(body) };
  return redact(body) as Record<string, unknown>;
}

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditLogService: AuditLogService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const action = this.reflector.get<string>(
      AUDIT_LOG_ACTION_KEY,
      context.getHandler(),
    );

    if (!action) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithUser & Request>();
    const userId = req.user?.id;
    const userName = req.user?.name;
    const ipAddress =
      req.ip ||
      (req.headers['x-forwarded-for'] as string) ||
      req.socket?.remoteAddress;

    const details: Record<string, unknown> = {
      ...sanitizeBody(req.body),
      params: redact(req.params),
    };

    return next.handle().pipe(
      tap({
        next: () => {
          this.auditLogService
            .logAction(userId, action, ipAddress, details, userName)
            .catch((err) => {
              console.error('Failed to save audit log:', err);
            });
        },
        error: (error: Error) => {
          const errorDetails = { error: error.message, ...details };
          this.auditLogService
            .logAction(userId, `${action}_FAILED`, ipAddress, errorDetails, userName)
            .catch((err) => {
              console.error('Failed to save audit log error:', err);
            });
        },
      }),
    );
  }
}
