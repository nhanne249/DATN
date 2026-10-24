import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

const pick = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/**
 * Property the request is scoped to: query.propertyId, else body.propertyId (PropertyAccessGuard
 * injects / validates it for non-admin users). Undefined for admins that don't pass one.
 * Reads the raw body, so it works even when the route DTO doesn't declare propertyId.
 */
export const ScopedPropertyId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): string | undefined => {
    const req = ctx.switchToHttp().getRequest<Request>();
    const body = req.body as Record<string, unknown> | undefined;
    return pick(req.query?.propertyId) ?? pick(body?.propertyId);
  },
);
