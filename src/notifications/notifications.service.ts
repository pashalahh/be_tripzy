import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { Notification } from './entities/notification.entity.js';
import { NotificationRefType, NotificationType } from './enums/notification-type.enum.js';
import { NotificationQueryDto } from './dto/notification-query.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string;
  refType?: NotificationRefType;
  refId?: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
  ) {}

  // Dipanggil modul lain saat ada kejadian (verifikasi Biro, booking baru, dst.).
  // manager (opsional) dipakai jika dipanggil di dalam transaction, supaya
  // notifikasi hanya tersimpan jika proses utamanya berhasil.
  async create(input: CreateNotificationInput, manager?: EntityManager): Promise<Notification> {
    const repo = manager ? manager.getRepository(Notification) : this.notificationRepository;

    return await repo.save(
      repo.create({
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body ?? null,
        refType: input.refType ?? null,
        refId: input.refId ?? null,
      }),
    );
  }

  // Kotak masuk milik sendiri (terbaru di atas)
  async findMine(userId: string, query: NotificationQueryDto) {
    const [items, total] = await this.notificationRepository.findAndCount({
      where: query.unreadOnly ? { userId, isRead: false } : { userId },
      order: { createdAt: 'DESC' },
      ...toSkipTake(query),
    });

    return paginate(items, total, query.page, query.limit);
  }

  // Angka untuk titik merah di ikon lonceng
  async countUnread(userId: string): Promise<{ unreadCount: number }> {
    const unreadCount = await this.notificationRepository.count({
      where: { userId, isRead: false },
    });
    return { unreadCount };
  }

  // Selalu dicari berdasarkan id DAN pemilik, sehingga notifikasi orang lain
  // tidak bisa disentuh (hasilnya 404, bukan 403, supaya keberadaannya tidak bocor).
  async markAsRead(id: string, userId: string): Promise<Notification> {
    const notification = await this.notificationRepository.findOneBy({ id, userId });

    if (!notification) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Notifikasi tidak ditemukan');
    }

    notification.isRead = true;
    return await this.notificationRepository.save(notification);
  }

  async markAllAsRead(userId: string): Promise<{ message: string }> {
    await this.notificationRepository.update({ userId, isRead: false }, { isRead: true });
    return { message: 'Semua notifikasi ditandai sudah dibaca' };
  }
}
