import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { ROLE } from '../../user/enum/role';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() } as any;
    guard = new RolesGuard(reflector);
  });

  const createContext = (user?: { role: ROLE; id: string }) =>
    ({
      switchToHttp: () => ({
        getRequest: () => (user ? { user } : {}),
      }),
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
    }) as unknown as ExecutionContext;

  it('should allow access when no roles are required', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue(null);

    const result = guard.canActivate(createContext({ role: ROLE.CUSTOMER, id: '1' }));

    expect(result).toBe(true);
  });

  it('should allow access when roles array is empty', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([]);

    const result = guard.canActivate(createContext({ role: ROLE.CUSTOMER, id: '1' }));

    expect(result).toBe(true);
  });

  it('should allow ADMIN when @Roles(ADMIN) is set', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([ROLE.ADMIN]);

    const result = guard.canActivate(createContext({ role: ROLE.ADMIN, id: '1' }));

    expect(result).toBe(true);
  });

  it('should block INTERNAL_USER when @Roles(ADMIN) is set', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([ROLE.ADMIN]);

    const result = guard.canActivate(createContext({ role: ROLE.INTERNAL_USER, id: '1' }));

    expect(result).toBe(false);
  });

  it('should block CUSTOMER when @Roles(ADMIN) is set', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([ROLE.ADMIN]);

    const result = guard.canActivate(createContext({ role: ROLE.CUSTOMER, id: '1' }));

    expect(result).toBe(false);
  });

  it('should allow ADMIN and INTERNAL_USER when @Roles(ADMIN, INTERNAL_USER)', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([ROLE.ADMIN, ROLE.INTERNAL_USER]);

    expect(guard.canActivate(createContext({ role: ROLE.ADMIN, id: '1' }))).toBe(true);
    expect(guard.canActivate(createContext({ role: ROLE.INTERNAL_USER, id: '1' }))).toBe(true);
  });

  it('should block CUSTOMER when @Roles(ADMIN, INTERNAL_USER)', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([ROLE.ADMIN, ROLE.INTERNAL_USER]);

    const result = guard.canActivate(createContext({ role: ROLE.CUSTOMER, id: '1' }));

    expect(result).toBe(false);
  });

  it('should block when no user in request', () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue([ROLE.ADMIN]);

    const result = guard.canActivate(createContext(undefined));

    expect(result).toBe(false);
  });
});
