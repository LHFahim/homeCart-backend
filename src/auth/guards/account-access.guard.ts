import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PanelType } from 'src/common/enum/auth.enum';

/** Allows admins only. Use after JwtAuthGuard. */
@Injectable()
export class AdminOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest();

    if (user?.panelType === PanelType.ADMIN) return true;

    throw new ForbiddenException('Only an admin can do this');
  }
}

/** Allows people to reach their own account (`:id`), and admins any account. */
@Injectable()
export class SelfOrAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user, params } = context.switchToHttp().getRequest();

    if (user?.panelType === PanelType.ADMIN) return true;
    if (user?.id && user.id === params.id) return true;

    throw new ForbiddenException('You can only access your own account');
  }
}
