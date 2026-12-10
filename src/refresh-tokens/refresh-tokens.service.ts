import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { Repository } from 'typeorm';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

@Injectable()
export class RefreshTokensService {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly config: ConfigService,
  ) {}

  // Membuat refresh token baru. Yang dikirim ke client adalah token asli,
  // yang disimpan di database hanya hash-nya.
  async issue(userId: string): Promise<IssuedRefreshToken> {
    const token = randomBytes(48).toString('base64url');
    const days = Number(this.config.get('REFRESH_TOKEN_DAYS') ?? 30);
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    await this.refreshTokenRepository.save(
      this.refreshTokenRepository.create({
        userId,
        tokenHash: this.hash(token),
        expiresAt,
      }),
    );

    return { token, expiresAt };
  }

  // Menukar refresh token lama dengan yang baru (rotasi). Token lama langsung dicabut.
  // Jika token yang SUDAH dicabut dipakai lagi, kemungkinan token dicuri ->
  // semua sesi user itu dicabut.
  async rotate(token: string): Promise<IssuedRefreshToken & { userId: string }> {
    const record = await this.refreshTokenRepository.findOneBy({
      tokenHash: this.hash(token),
    });

    if (!record) {
      throw this.invalidToken();
    }

    if (record.revoked) {
      await this.revokeAllForUser(record.userId);
      throw this.invalidToken();
    }

    if (record.expiresAt < new Date()) {
      throw this.invalidToken();
    }

    record.revoked = true;
    await this.refreshTokenRepository.save(record);

    const next = await this.issue(record.userId);
    return { userId: record.userId, ...next };
  }

  // Logout: cabut satu token (tidak error jika tokennya tidak ada)
  async revoke(token: string): Promise<void> {
    await this.refreshTokenRepository.update(
      { tokenHash: this.hash(token) },
      { revoked: true },
    );
  }

  // Dipakai saat ganti/reset password, akun diblokir, atau akun dihapus
  async revokeAllForUser(userId: string): Promise<void> {
    await this.refreshTokenRepository.update({ userId, revoked: false }, { revoked: true });
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private invalidToken(): AppException {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.REFRESH_TOKEN_INVALID,
      'Sesi berakhir, silakan login kembali',
    );
  }
}
