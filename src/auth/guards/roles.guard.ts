import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import type { JwtPayload } from '../interfaces/jwt-payload.interface.js';

// Guard 2: cek apakah role user cocok dengan @Roles(...) di endpoint.
// Harus dipasang SETELAH AuthGuard: @UseGuards(AuthGuard, RolesGuard)
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Tidak ada @Roles -> semua user yang sudah login boleh masuk
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: JwtPayload }>();
    const user = request.user;

    if (!user || !requiredRoles.includes(user.role)) {
      throw new ForbiddenException('Anda tidak punya akses ke halaman ini');
    }

    return true;
  }
}
