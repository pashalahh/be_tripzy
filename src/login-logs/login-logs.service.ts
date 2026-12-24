import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LoginLog } from './entities/login-log.entity.js';
import { LoginFailReason } from './enums/login-fail-reason.enum.js';
import { LoginLogQueryDto } from './dto/login-log-query.dto.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { endOfDayWib, startOfDayWib } from '../common/utils/wib-date.util.js';

export interface RecordLoginInput {
  userId?: string | null;
  email: string;
  role?: UserRole | null;
  success: boolean;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const MAX_EMAIL_LEN = 150;
const MAX_REASON_LEN = 100;
const MAX_IP_LEN = 45;
const MAX_UA_LEN = 255;

// Memotong teks opsional sesuai batas kolom DB agar header panjang (mis. User-Agent) tidak menggagalkan insert log
const clamp = (value: string | null | undefined, max: number): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
};

@Injectable()
export class LoginLogsService {
  private readonly logger = new Logger(LoginLogsService.name);

  constructor(
    @InjectRepository(LoginLog)
    private readonly loginLogRepository: Repository<LoginLog>,
  ) {}

  // Mencatat satu percobaan login ke DB; tidak melempar error agar proses login tidak terganggu,
  // namun semua kolom string dipotong aman agar tidak bisa dimanfaatkan untuk membypass lockout.
  async record(input: RecordLoginInput): Promise<void> {
    try {
      await this.loginLogRepository.save(
        this.loginLogRepository.create({
          userId: input.userId ?? null,
          email: this.normalizeEmail(input.email),
          role: input.role ?? null,
          success: input.success,
          reason: clamp(input.reason, MAX_REASON_LEN),
          ipAddress: clamp(input.ipAddress, MAX_IP_LEN),
          userAgent: clamp(input.userAgent, MAX_UA_LEN),
        }),
      );
    } catch (error) {
      this.logger.error('Gagal mencatat login_logs', error instanceof Error ? error.stack : String(error));
    }
  }

  // Menghitung jumlah login gagal berturut-turut untuk satu email dalam N menit terakhir
  // (reset sejak login sukses terakhir; memakai IS DISTINCT FROM agar reason NULL tetap terhitung).
  async countRecentFailures(email: string, windowMinutes: number): Promise<number> {
    const normalizedEmail = this.normalizeEmail(email);
    const safeWindow = Number.isFinite(windowMinutes) && windowMinutes > 0 ? windowMinutes : 15;
    const since = new Date(Date.now() - safeWindow * 60 * 1000);

    const lastSuccess = await this.loginLogRepository.findOne({
      where: { email: normalizedEmail, success: true },
      select: { createdAt: true },
      order: { createdAt: 'DESC' },
    });

    const from = lastSuccess && lastSuccess.createdAt > since ? lastSuccess.createdAt : since;

    return await this.loginLogRepository
      .createQueryBuilder('log')
      .where('log.email = :email', { email: normalizedEmail })
      .andWhere('log.success = false')
      .andWhere('log.reason IS DISTINCT FROM :locked', { locked: LoginFailReason.LOCKED })
      .andWhere('log.createdAt > :from', { from })
      .getCount();
  }

  // Mengambil daftar log login untuk Admin dengan filter tanggal WIB, pencarian email, dan paginasi
  async findAll(query: LoginLogQueryDto) {
    if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'dateFrom tidak boleh setelah dateTo');
    }

    const { skip, take } = toSkipTake(query);
    const qb = this.loginLogRepository
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .skip(skip)
      .take(take);

    if (query.search) {
      qb.andWhere('log.email ILIKE :search', { search: `%${escapeLike(query.search)}%` });
    }
    if (query.success !== undefined) {
      qb.andWhere('log.success = :success', { success: query.success });
    }
    if (query.dateFrom) {
      qb.andWhere('log.createdAt >= :from', { from: startOfDayWib(query.dateFrom) });
    }
    if (query.dateTo) {
      qb.andWhere('log.createdAt <= :to', { to: endOfDayWib(query.dateTo) });
    }

    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query.page, query.limit);
  }

  // Menyeragamkan email (lowercase, trim, potong maks 150 karakter) agar pencocokan lockout konsisten
  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase().slice(0, MAX_EMAIL_LEN);
  }
}