import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { type EntityManager, Repository } from 'typeorm';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

const DEFAULT_REFRESH_TOKEN_DAYS = 30;
// Simpan token yang sudah lewat masa berlaku selama 7 hari untuk jejak/deteksi reuse sebelum dihapus permanen
const CLEANUP_RETENTION_DAYS = 7;

type RotateOutcome =
  | { status: 'invalid' }
  | { status: 'ok'; userId: string; token: string; expiresAt: Date };

@Injectable()
export class RefreshTokensService {
  private readonly logger = new Logger(RefreshTokensService.name);
  private isCleaning = false;

  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly config: ConfigService,
  ) {}

  // Membuat refresh token acak baru untuk user; hanya hash-nya yang disimpan di DB
  async issue(userId: string, manager?: EntityManager): Promise<IssuedRefreshToken> {
    const repo = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepository;
    const token = randomBytes(48).toString('base64url');
    const days = this.getTtlDays();
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    await repo.save(
      repo.create({
        userId,
        tokenHash: this.hash(token),
        expiresAt,
      }),
    );

    return { token, expiresAt };
  }

  // Menukar refresh token lama dengan yang baru secara atomik (anti race-condition).
  // Jika token yang sudah dicabut dipakai lagi (indikasi pencurian), semua sesi user dicabut lalu di-commit.
  async rotate(token: string): Promise<IssuedRefreshToken & { userId: string }> {
    if (!token || !token.trim()) {
      throw this.invalidToken();
    }

    const tokenHash = this.hash(token);

    const outcome = await this.refreshTokenRepository.manager.transaction<RotateOutcome>(async (manager) => {
      const repo = manager.getRepository(RefreshToken);
      const record = await repo
        .createQueryBuilder('rt')
        .setLock('pessimistic_write')
        .where('rt.tokenHash = :tokenHash', { tokenHash })
        .getOne();

      if (!record) {
        return { status: 'invalid' };
      }

      // Reuse detection: cabut semua sesi user di transaksi ini dan JANGAN lempar error di dalam transaksi
      // agar perintah pencabutan benar-benar ter-commit (tidak ikut di-rollback)
      if (record.revoked) {
        this.logger.warn(`Deteksi pemakaian ulang refresh token (userId=${record.userId}), semua sesi dicabut`);
        await this.revokeAllForUser(record.userId, manager);
        return { status: 'invalid' };
      }

      if (record.expiresAt <= new Date()) {
        return { status: 'invalid' };
      }

      record.revoked = true;
      await repo.save(record);

      const next = await this.issue(record.userId, manager);
      return { status: 'ok', userId: record.userId, ...next };
    });

    if (outcome.status !== 'ok') {
      throw this.invalidToken();
    }

    return { userId: outcome.userId, token: outcome.token, expiresAt: outcome.expiresAt };
  }

  // Mencabut satu refresh token saat user logout (aman dipanggil walau token tidak ditemukan)
  async revoke(token: string): Promise<void> {
    if (!token || !token.trim()) return;
    await this.refreshTokenRepository.update({ tokenHash: this.hash(token) }, { revoked: true });
  }

  // Mencabut seluruh sesi aktif milik satu user (saat ganti/reset password, blokir, atau hapus akun)
  async revokeAllForUser(userId: string, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepository;
    await repo.update({ userId, revoked: false }, { revoked: true });
  }

  // Penjadwal harian jam 03.00: membersihkan token yang sudah kedaluwarsa > 7 hari agar tabel tidak membengkak
  @Cron('0 3 * * *')
  async handleCleanupCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;
    if (this.isCleaning) return;

    this.isCleaning = true;
    try {
      const deleted = await this.cleanupExpired();
      if (deleted > 0) this.logger.log(`Membersihkan ${deleted} refresh token kedaluwarsa`);
    } catch (error) {
      this.logger.error('Gagal membersihkan refresh_tokens kedaluwarsa', error instanceof Error ? error.stack : String(error));
    } finally {
      this.isCleaning = false;
    }
  }

  // Menghapus token yang sudah melewati masa retensi setelah kedaluwarsa; mengembalikan jumlah baris terhapus
  async cleanupExpired(retentionDays = CLEANUP_RETENTION_DAYS): Promise<number> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const result = await this.refreshTokenRepository
      .createQueryBuilder()
      .delete()
      .from(RefreshToken)
      .where('expires_at < :cutoff', { cutoff })
      .execute();
    return result.affected ?? 0;
  }

  // Membaca masa berlaku refresh token (hari) dari env dengan fallback aman jika env kosong/tidak valid
  private getTtlDays(): number {
    const raw = this.config.get<string | number>('REFRESH_TOKEN_DAYS');
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_REFRESH_TOKEN_DAYS;
  }

  // Mengubah token mentah menjadi hash SHA-256 hex untuk disimpan/dicari di database
  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  // Membuat exception 401 standar saat refresh token tidak valid, dicabut, atau kedaluwarsa
  private invalidToken(): AppException {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.REFRESH_TOKEN_INVALID,
      'Sesi berakhir, silakan login kembali',
    );
  }
}