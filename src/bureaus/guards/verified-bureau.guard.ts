import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { BureausService } from '../bureaus.service.js';
import { VerificationStatus } from '../enums/verification-status.enum.js';
import type { JwtPayload } from '../../auth/interfaces/jwt-payload.interface.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCode } from '../../common/constants/error-code.constant.js';

// Guard 3: hanya Biro berstatus VERIFIED (BR-07). Dipakai di endpoint buat trip & kirim penawaran.
// Pemasangan: @UseGuards(AuthGuard, RolesGuard, VerifiedBureauGuard) @Roles(UserRole.BIRO)
@Injectable()
export class VerifiedBureauGuard implements CanActivate {
  constructor(private readonly bureausService: BureausService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ user?: JwtPayload }>();
    const bureau = request.user
      ? await this.bureausService.findByUserId(request.user.sub)
      : null;

    if (!bureau || bureau.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.BUREAU_NOT_VERIFIED,
        'Biro Anda belum terverifikasi. Unggah dokumen dan tunggu persetujuan Admin.',
      );
    }

    return true;
  }
}
