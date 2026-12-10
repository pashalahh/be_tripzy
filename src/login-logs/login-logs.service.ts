import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Not, Repository } from 'typeorm';
import { LoginLog } from './entities/login-log.entity.js';
import { LoginFailReason } from './enums/login-fail-reason.enum.js';
import { LoginLogQueryDto } from './dto/login-log-query.dto.js';
import { UserRole } from '../user/enums/user-role.enum.js';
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

@Injectable()
export class LoginLogsService {
  private readonly logger = new Logger(LoginLogsService.name);

  constructor(
    @InjectRepository(LoginLog)
    private readonly loginLogRepository: Repository<LoginLog>,
  ) {}

  // Mencatat satu percobaan login. Jika pencatatan gagal, login TIDAK ikut gagal
  // (catatan hanya pelengkap), tetapi kegagalannya masuk log aplikasi.
  async record(input: RecordLoginInput): Promise<void> {
    try {
      await this.loginLogRepository.save(
        this.loginLogRepository.create({
          userId: input.userId ?? null,
          email: input.email,
          role: input.role ?? null,
          success: input.success,
          reason: input.reason ?? null,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        }),
      );
    } catch (error) {
      this.logger.error('Gagal mencatat login_logs', error instanceof Error ? error.stack : '');
    }
  }

  // Jumlah login GAGAL berturut-turut untuk satu email dalam N menit terakhir.
  // Hitungan mulai dari login berhasil terakhir (login berhasil = hitungan kembali 0).
  // Percobaan yang ditolak karena terkunci tidak ikut dihitung agar kunci tidak diperpanjang terus.
  async countRecentFailures(email: string, windowMinutes: number): Promise<number> {
    const since = new Date(Date.now() - windowMinutes * 60 * 1000);

    const lastSuccess = await this.loginLogRepository.findOne({
      where: { email, success: true },
      order: { createdAt: 'DESC' },
    });

    const from = lastSuccess && lastSuccess.createdAt > since ? lastSuccess.createdAt : since;

    return await this.loginLogRepository.count({
      where: {
        email,
        success: false,
        reason: Not(LoginFailReason.LOCKED),
        createdAt: MoreThan(from),
      },
    });
  }

  // Daftar log untuk Admin (baca saja): filter tanggal (WIB), pencarian email, paginasi
  async findAll(query: LoginLogQueryDto) {
    const qb = this.loginLogRepository
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .skip(toSkipTake(query).skip)
      .take(toSkipTake(query).take);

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
}
