import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { JwtPayload } from '../interfaces/jwt-payload.interface.js';
import { User } from '../../user/entities/user.entity.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCode } from '../../common/constants/error-code.constant.js';

interface RequestWithUser {
  headers: { authorization?: string };
  user?: JwtPayload;
}

// Guard 1: cek apakah user sudah login.
//   1) Token JWT harus valid (tanda tangan dan masa berlaku).
//   2) Akun di DATABASE harus masih ada dan aktif.
// Langkah 2 penting: JWT tidak bisa "ditarik kembali". Tanpa pengecekan ini, akun yang
// diblokir atau dihapus Admin masih bisa memakai access token lamanya sampai kedaluwarsa.
// Role juga diambil dari database, jadi perubahan role langsung berlaku di request berikutnya,
// bukan menunggu token lama habis.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();

    // Header: Authorization: Bearer <token>
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) {
      throw new UnauthorizedException('Silakan login terlebih dahulu');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Token tidak valid atau sudah kedaluwarsa');
    }

    // Satu query berdasarkan primary key (cepat). softDelete: baris yang dihapus tidak ditemukan.
    const account = await this.dataSource
      .getRepository(User)
      .findOne({ where: { id: payload.sub }, select: { id: true, email: true, role: true, isActive: true } });

    if (!account || !account.isActive) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.ACCOUNT_INACTIVE,
        'Akun tidak aktif atau sudah dihapus',
      );
    }

    request.user = { ...payload, email: account.email, role: account.role };
    return true;
  }
}
