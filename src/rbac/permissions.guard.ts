import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsService } from './permissions.service.js';
import { REQUIRED_PERMISSIONS_KEY } from './require-permissions.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

// Guard izin. Dipasang SETELAH AuthGuard (yang mengisi request.user). Endpoint tanpa
// @RequirePermissions dibiarkan lewat (tetap dijaga @Roles seperti biasa).
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndMerge<string[]>(REQUIRED_PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    if (!required || required.length === 0) return true;

    const user = context.switchToHttp().getRequest<{ user?: JwtPayload }>().user;
    if (!user) throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED, 'Silakan login terlebih dahulu');

    const owned = await this.permissions.codes(user.sub, user.role);
    const missing = required.filter((code) => !owned.has(code));
    if (missing.length > 0) {
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, `Anda tidak memiliki izin untuk aksi ini (${missing.join(', ')})`);
    }
    return true;
  }
}
