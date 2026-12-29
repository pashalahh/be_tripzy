import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Bureau } from './entities/bureau.entity.js';
import { VerificationStatus } from './enums/verification-status.enum.js';
import { BureauQueryDto } from './dto/bureau-query.dto.js';
import { VerifyBureauDto } from './dto/verify-bureau.dto.js';
import { BureauDocumentsService } from './bureau-documents.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { BureauAiReviewService } from './bureau-ai-review.service.js';

// Verifikasi Biro oleh Admin (FR-D02, BR-07)
@Injectable()
export class AdminBureausService {
  constructor(
    @InjectRepository(Bureau)
    private readonly bureauRepository: Repository<Bureau>,
    private readonly documentsService: BureauDocumentsService,
    private readonly notificationsService: NotificationsService,
    private readonly dataSource: DataSource,
    @Optional() private readonly aiReviewService?: BureauAiReviewService,
  ) {}

  // Daftar Biro. Untuk antrean PENDING, yang paling lama menunggu tampil paling atas.
  async findAll(query: BureauQueryDto) {
    const isPendingQueue = query.status === VerificationStatus.PENDING;
    const { skip, take } = toSkipTake(query);

    const qb = this.bureauRepository
      .createQueryBuilder('bureau')
      .leftJoinAndSelect('bureau.user', 'user')
      .orderBy(
        isPendingQueue ? 'bureau.updatedAt' : 'bureau.createdAt',
        isPendingQueue ? 'ASC' : 'DESC',
      )
      .skip(skip)
      .take(take);

    if (query.status) {
      qb.andWhere('bureau.verificationStatus = :status', { status: query.status });
    }
    if (query.search) {
      qb.andWhere('(bureau.companyName ILIKE :search OR user.email ILIKE :search)', {
        search: `%${escapeLike(query.search)}%`,
      });
    }

    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query.page, query.limit);
  }

  // Detail Biro + daftar dokumennya (link unduh, bukan lokasi file)
  async findOne(id: string) {
    const bureau = await this.bureauRepository.findOne({
      where: { id },
      relations: { user: true },
    });
    if (!bureau) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Biro tidak ditemukan');
    }

    const documents = await this.documentsService.listByBureauId(id);
    return { ...bureau, documents };
  }

  // Admin menyetujui / menolak. Status Biro dan notifikasinya disimpan dalam SATU transaction:
  // keduanya berhasil, atau keduanya dibatalkan.
  async verify(id: string, adminId: string, dto: VerifyBureauDto) {
    const note = dto.note?.trim() || null;
    if (dto.status === VerificationStatus.REJECTED && !note) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Catatan wajib diisi saat menolak Biro',
        [{ field: 'note', message: 'Catatan wajib diisi saat menolak Biro' }],
      );
    }

    const approved = dto.status === VerificationStatus.VERIFIED;

    const updated = await this.dataSource.transaction(async (manager) => {
      const bureau = await manager.getRepository(Bureau).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!bureau) {
        throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Biro tidak ditemukan');
      }

      if (bureau.verificationStatus !== VerificationStatus.PENDING) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'Hanya Biro berstatus PENDING yang dapat diverifikasi',
        );
      }

      if (approved) {
        const docs = await this.documentsService.listByBureauId(bureau.id);
        if (docs.length === 0) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CONFLICT,
            'Biro tidak memiliki dokumen verifikasi sehingga tidak dapat disetujui',
          );
        }
      }

      bureau.verificationStatus = dto.status;
      bureau.verificationNote = note;
      bureau.verifiedBy = adminId;
      bureau.verifiedAt = new Date();

      await manager.getRepository(Bureau).save(bureau);

      await this.notificationsService.create(
        {
          userId: bureau.userId,
          type: approved ? NotificationType.BIRO_VERIFIED : NotificationType.BIRO_REJECTED,
          title: approved ? 'Biro Anda terverifikasi' : 'Verifikasi Biro ditolak',
          body: approved
            ? 'Selamat! Anda sekarang dapat membuat trip dan mengirim penawaran.'
            : `Alasan: ${note}. Perbaiki lalu unggah ulang dokumen Anda.`,
        },
        manager,
      );

      return bureau;
    });

    return {
      message: approved ? 'Biro berhasil diverifikasi' : 'Biro ditolak',
      bureau: {
        id: updated.id,
        verificationStatus: updated.verificationStatus,
        verificationNote: updated.verificationNote,
        verifiedAt: updated.verifiedAt,
      },
    };
  }

  async aiReview(id: string) {
  if (!this.aiReviewService) {
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.SERVICE_UNAVAILABLE,
      'Layanan AI verifikasi dokumen belum diaktifkan',
    );
  }
  return await this.aiReviewService.runAndSave(id);
}
}
