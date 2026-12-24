import { HttpStatus, Injectable } from '@nestjs/common'; // <-- BARU: tambah HttpStatus
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { BookingLog } from './entities/booking-log.entity.js';
import { BookingStatus } from './enums/booking.enums.js';
import { BookingLogQueryDto } from './dto/booking-log-query.dto.js';
import { AppException } from '../common/exceptions/app.exception.js'; // <-- BARU
import { ErrorCode } from '../common/constants/error-code.constant.js'; // <-- BARU
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { endOfDayWib, startOfDayWib } from '../common/utils/wib-date.util.js';

export interface RecordBookingLogInput {
  bookingId: string;
  actorId?: string | null;
  fromStatus?: BookingStatus | null;
  toStatus: BookingStatus;
  note?: string | null;
}

@Injectable()
export class BookingLogsService {
  constructor(
    @InjectRepository(BookingLog)
    private readonly logRepository: Repository<BookingLog>,
  ) {}

  // Selalu dipanggil di dalam transaction yang SAMA dengan perubahan status pesanan:
  // status berubah <=> log tercatat (tidak ada perubahan tanpa jejak).
  async record(manager: EntityManager | null, input: RecordBookingLogInput): Promise<void> {
    const repo = manager ? manager.getRepository(BookingLog) : this.logRepository;

    await repo.save(
      repo.create({
        bookingId: input.bookingId,
        actorId: input.actorId ?? null,
        fromStatus: input.fromStatus ?? null,
        toStatus: input.toStatus,
        // kolom note maksimal 255 karakter
        note: input.note ? input.note.slice(0, 255) : null,
      }),
    );
  }

  // Daftar log untuk Admin (FR-D06): baca saja, filter, paginasi
  async findAll(query: BookingLogQueryDto) {
    // <-- BARU: tolak jika rentang tanggal terbalik
    if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'dateFrom tidak boleh setelah dateTo',
        [{ field: 'dateFrom', message: 'dateFrom tidak boleh setelah dateTo' }],
      );
    }

    const { skip, take } = toSkipTake(query);

    const qb = this.logRepository
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.booking', 'booking')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'ASC') // <-- BARU: tie-breaker agar paginasi tidak lompat/dobel
      .skip(skip)
      .take(take);

    if (query.bookingId) qb.andWhere('log.bookingId = :bookingId', { bookingId: query.bookingId });
    if (query.toStatus) qb.andWhere('log.toStatus = :toStatus', { toStatus: query.toStatus });
    if (query.dateFrom) qb.andWhere('log.createdAt >= :from', { from: startOfDayWib(query.dateFrom) });
    if (query.dateTo) qb.andWhere('log.createdAt <= :to', { to: endOfDayWib(query.dateTo) });

    const [rows, total] = await qb.getManyAndCount();

    const items = rows.map((log) => ({
      id: log.id,
      bookingId: log.bookingId,
      bookingCode: log.booking?.bookingCode ?? null,
      actorId: log.actorId,
      fromStatus: log.fromStatus,
      toStatus: log.toStatus,
      note: log.note,
      createdAt: log.createdAt,
    }));

    return paginate(items, total, query.page, query.limit);
  }
}