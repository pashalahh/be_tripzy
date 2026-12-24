import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Booking } from './entities/booking.entity.js';
import { BookingLog } from './entities/booking-log.entity.js';
import { Payment } from './entities/payment.entity.js';
import { PaymentStatus, RefundStatus } from './enums/booking.enums.js';
import { AdminBookingQueryDto } from './dto/admin-booking-query.dto.js';
import { MarkRefundedDto } from './dto/mark-refunded.dto.js';
import { BookingLogsService } from './booking-logs.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';

// Pemantauan pesanan dan proses refund oleh Admin (FR-D08)
@Injectable()
export class AdminBookingsService {
  constructor(
    @InjectRepository(Booking) private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Payment) private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(BookingLog) private readonly logRepository: Repository<BookingLog>,
    private readonly dataSource: DataSource,
    private readonly logs: BookingLogsService,
    private readonly notifications: NotificationsService,
  ) {}

  async findAll(query: AdminBookingQueryDto) {
    const { skip, take } = toSkipTake(query);

    const qb = this.bookingRepository
      .createQueryBuilder('b')
      .withDeleted()
      .innerJoinAndSelect('b.user', 'u')
      .innerJoinAndSelect('b.trip', 't')
      .where('b.deletedAt IS NULL')
      .orderBy('b.createdAt', query.refundStatus === RefundStatus.PENDING ? 'ASC' : 'DESC')
      .addOrderBy('b.id', 'ASC')
      .skip(skip)
      .take(take);

    if (query.status) qb.andWhere('b.status = :status', { status: query.status });
    if (query.refundStatus) qb.andWhere('b.refundStatus = :refundStatus', { refundStatus: query.refundStatus });
    if (query.tripId) qb.andWhere('b.tripId = :tripId', { tripId: query.tripId });
    if (query.search) {
      qb.andWhere('(b.bookingCode ILIKE :search OR u.name ILIKE :search OR u.email ILIKE :search)', {
        search: `%${escapeLike(query.search)}%`,
      });
    }

    const [rows, total] = await qb.getManyAndCount();
    const items = rows.map((b) => ({
      id: b.id,
      bookingCode: b.bookingCode,
      status: b.status,
      participantCount: b.participantCount,
      totalAmount: b.totalAmount,
      refundStatus: b.refundStatus,
      refundAmount: b.refundAmount,
      paidAt: b.paidAt,
      expiresAt: b.expiresAt,
      createdAt: b.createdAt,
      user: { id: b.user.id, name: b.user.name, email: b.user.email },
      trip: { id: b.trip.id, title: b.trip.title, departureDate: b.trip.departureDate },
    }));

    return paginate(items, total, query.page, query.limit);
  }

  // Detail lengkap, termasuk rekening tujuan refund (hanya Admin yang melihatnya)
  async findOne(id: string) {
    const booking = await this.bookingRepository
      .createQueryBuilder('b')
      .withDeleted()
      .innerJoinAndSelect('b.user', 'u')
      .innerJoinAndSelect('b.trip', 't')
      .leftJoinAndSelect('b.passengers', 'p')
      .leftJoinAndSelect('b.pickupPoint', 'pp')
      .where('b.id = :id', { id })
      .andWhere('b.deletedAt IS NULL')
      .getOne();
    if (!booking) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Pesanan tidak ditemukan');
    }

    const payments = await this.paymentRepository.find({ where: { bookingId: id }, order: { createdAt: 'ASC' } });
    const history = await this.logRepository.find({ where: { bookingId: id }, order: { createdAt: 'ASC' } });

    return {
      id: booking.id,
      bookingCode: booking.bookingCode,
      status: booking.status,
      participantCount: booking.participantCount,
      totalAmount: booking.totalAmount,
      expiresAt: booking.expiresAt,
      paidAt: booking.paidAt,
      notes: booking.notes,
      cancelledAt: booking.cancelledAt,
      cancelReason: booking.cancelReason,
      refund: {
        status: booking.refundStatus,
        amount: booking.refundAmount,
        account: booking.refundAccount,
      },
      user: { id: booking.user.id, name: booking.user.name, email: booking.user.email, phone: booking.user.phone },
      trip: { id: booking.trip.id, title: booking.trip.title, departureDate: booking.trip.departureDate },
      pickupPoint: booking.pickupPoint ? { id: booking.pickupPoint.id, name: booking.pickupPoint.name } : null,
      passengers: booking.passengers.map((p) => ({ id: p.id, fullName: p.fullName, phone: p.phone, isCheckedIn: p.isCheckedIn })),
      payments: payments.map((p) => ({
        orderId: p.orderId,
        amount: p.amount,
        status: p.status,
        paymentMethod: p.paymentMethod,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      })),
      history: history.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, createdAt: h.createdAt })),
    };
  }

  // Admin sudah mentransfer uang ke Wisatawan, lalu menandai refund selesai
  async markRefunded(id: string, adminId: string, dto: MarkRefundedDto) {
    await this.dataSource.transaction(async (manager) => {
      const booking = await manager
        .getRepository(Booking)
        .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!booking) {
        throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Pesanan tidak ditemukan');
      }

      // Hanya refund yang MENUNGGU yang bisa ditandai selesai (mencegah ditandai dua kali)
      if (booking.refundStatus !== RefundStatus.PENDING) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          booking.refundStatus === RefundStatus.REFUNDED
            ? 'Refund pesanan ini sudah ditandai selesai sebelumnya'
            : 'Pesanan ini tidak memiliki refund yang menunggu',
        );
      }

      // Cegah double refund jika cron auto-refund sedang menghubungi Midtrans
      const LEASE_MS = 5 * 60_000;
      if (
        booking.refundProcessingAt &&
        Date.now() - booking.refundProcessingAt.getTime() < LEASE_MS
      ) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'Refund otomatis sedang diproses ke Midtrans. Tunggu beberapa saat lalu cek ulang statusnya.',
        );
      }

      booking.refundStatus = RefundStatus.REFUNDED;
      booking.refundProcessingAt = null;
      await manager.getRepository(Booking).save(booking);

      await manager
        .getRepository(Payment)
        .update({ bookingId: id, status: PaymentStatus.SETTLEMENT }, { status: PaymentStatus.REFUNDED });

      await this.logs.record(manager, {
        bookingId: id,
        actorId: adminId,
        fromStatus: booking.status,
        toStatus: booking.status,
        note: `Refund Rp ${booking.refundAmount} selesai: ${dto.note.trim()}`,
      });

      await this.notifications.create(
        {
          userId: booking.userId,
          type: NotificationType.REFUND_UPDATE,
          title: 'Refund selesai',
          body: `Dana Rp ${booking.refundAmount} telah dikembalikan. ${dto.note.trim()}`,
          refType: NotificationRefType.BOOKING,
          refId: booking.id,
        },
        manager,
      );
    });

    return { message: 'Refund ditandai selesai', booking: await this.findOne(id) };
  }
}
