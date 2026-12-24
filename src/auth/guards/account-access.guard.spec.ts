import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PanelType } from 'src/common/enum/auth.enum';
import { AdminOnlyGuard, SelfOrAdminGuard } from './account-access.guard';

const contextFor = (user: unknown, id?: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user, params: { id } }) }),
  }) as unknown as ExecutionContext;

const client = { id: 'a', panelType: PanelType.CLIENT };
const admin = { id: 'z', panelType: PanelType.ADMIN };

describe('account access guards', () => {
  it('lets people reach only their own account', () => {
    const guard = new SelfOrAdminGuard();

    expect(guard.canActivate(contextFor(client, 'a'))).toBe(true);
    expect(() => guard.canActivate(contextFor(client, 'b'))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(contextFor({}, undefined))).toThrow(
      ForbiddenException,
    );
  });

  it('lets admins reach any account', () => {
    expect(new SelfOrAdminGuard().canActivate(contextFor(admin, 'a'))).toBe(
      true,
    );
  });

  it('keeps admin-only routes to admins', () => {
    const guard = new AdminOnlyGuard();

    expect(guard.canActivate(contextFor(admin))).toBe(true);
    expect(() => guard.canActivate(contextFor(client))).toThrow(
      ForbiddenException,
    );
  });
});
