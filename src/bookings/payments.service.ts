import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { Booking } from './entities/booking.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, PaymentStatus, RefundStatus } from './enums/booking.enums.js';
import { BookingLogsService } from './booking-logs.service.js';
import { MidtransGatewayService } from './midtrans-gateway.service.js';
import { mapMidtransStatus } from './payment-status.util.js';
import { effectiveStatus } from './booking-policy.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { TripSeatsService } from '../trips/trip-seats.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { User } from '../user/entities/user.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ChatService } from '../chat/chat.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import {TripStatus} from "../trips/enums/trip-status.enum.js";

interface ApplyResult {
  changed: boolean;
  paymentStatus: PaymentStatus;
}

const REQUIRED_FIELDS = ['order_id', 'status_code', 'gross_amount', 'signature_key', 'transaction_status'];

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Booking) private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Payment) private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(User) private readonly userRepository: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly gateway: MidtransGatewayService,
    private readonly seats: TripSeatsService,
    private readonly logs: BookingLogsService,
    private readonly notifications: NotificationsService,
    // Opsional: tanpa ChatService (mis. di tes unit) pembayaran tetap berjalan normal
    @Optional() private readonly chat?: ChatService,
  ) {}

  // ============================================================
  //  MEMBUAT PEMBAYARAN  (POST /bookings/:id/payment)
  // ============================================================
  // Dua tahap supaya kunci database TIDAK ditahan saat menunggu Midtrans (jaringan bisa lambat):
  //   Tahap 1 (di dalam kunci pesanan): periksa pesanan, buat baris payment PENDING.
  //   Tahap 2 (di luar kunci)         : minta token ke Midtrans, simpan tokennya.
  async createPayment(userId: string, bookingId: string) {
    const prepared = await this.dataSource.transaction(async (manager) => {
      const booking = await manager
        .getRepository(Booking)
        .findOne({ where: { id: bookingId, userId }, lock: { mode: 'pessimistic_write' } });
      if (!booking) {
        throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Pesanan tidak ditemukan');
      }

      if (booking.status !== BookingStatus.PENDING_PAYMENT) {
        throw new AppException(
          HttpStatus.CONFLICT,
          booking.status === BookingStatus.EXPIRED ? ErrorCode.BOOKING_EXPIRED : ErrorCode.BOOKING_STATUS_INVALID,
          booking.status === BookingStatus.PAID
            ? 'Pesanan ini sudah dibayar'
            : 'Pesanan ini tidak lagi menunggu pembayaran',
        );
      }
      if (booking.expiresAt.getTime() <= Date.now()) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.BOOKING_EXPIRED, 'Batas waktu pembayaran sudah lewat. Silakan buat pesanan baru.');
      }

      const paymentRepo = manager.getRepository(Payment);
      const attempts = await paymentRepo.find({ where: { bookingId }, order: { createdAt: 'DESC' } });

      // Masih ada percobaan bayar yang berjalan -> pakai lagi (tidak membuat tagihan ganda)
      const active = attempts.find((p) => p.status === PaymentStatus.PENDING);
      if (active) {
        if (active.snapToken) return { payment: active, booking, reused: true };

        const STALE_PENDING_MS = 60_000;
        const createdMs = active.createdAt ? active.createdAt.getTime() : Date.now();
        if (Date.now() - createdMs < STALE_PENDING_MS) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.PAYMENT_IN_PROGRESS,
            'Pembayaran sedang disiapkan, coba lagi sebentar',
          );
        }

        // Sisa request sebelumnya yang crash sebelum mendapat token: tutup agar user bisa coba lagi
        await paymentRepo.update({ id: active.id }, { status: PaymentStatus.FAILED });
      }

      const payment = await paymentRepo.save(
        paymentRepo.create({
          bookingId,
          // Contoh: TRZ-20261220-K7M2QA-P1 (P1 = percobaan bayar pertama)
          orderId: `${booking.bookingCode}-P${attempts.length + 1}`,
          amount: booking.totalAmount,
          status: PaymentStatus.PENDING,
        }),
      );
      return { payment, booking, reused: false };
    });

    const { booking } = prepared;
    let { payment } = prepared;

    if (!prepared.reused) {
      const user = await this.userRepository.findOneBy({ id: userId });
      // floor: Midtrans tidak boleh menerima pembayaran SESUDAH batas waktu kita
      const minutes = Math.floor((booking.expiresAt.getTime() - Date.now()) / 60_000);

      try {
        if (minutes < 1) {
          throw new AppException(HttpStatus.CONFLICT, ErrorCode.BOOKING_EXPIRED, 'Batas waktu pembayaran hampir habis. Silakan buat pesanan baru.');
        }
        const snap = await this.gateway.createSnapTransaction({
          orderId: payment.orderId,
          grossAmount: payment.amount,
          customer: { name: user?.name ?? 'Wisatawan', email: user?.email ?? '', phone: user?.phone },
          expiryMinutes: minutes,
        });
        await this.paymentRepository.update({ id: payment.id }, { snapToken: snap.token });
        payment = { ...payment, snapToken: snap.token };
      } catch (error) {
        // Percobaan ini gagal: tutup supaya pengguna bisa mencoba lagi dengan order baru
        await this.paymentRepository.update({ id: payment.id }, { status: PaymentStatus.FAILED });
        throw error;
      }
    }

    return {
      message: 'Pembayaran siap. Buka halaman pembayaran untuk menyelesaikan.',
      orderId: payment.orderId,
      amount: payment.amount,
      snapToken: payment.snapToken,
      redirectUrl: this.gateway.redirectUrlFor(payment.snapToken!),
      expiresAt: booking.expiresAt,
      mode: this.gateway.mode,
    };
  }

  // ============================================================
  //  STATUS PEMBAYARAN  (GET /bookings/:id/payment-status)
  // ============================================================
  // Aplikasi memanggil ini berkala setelah pengguna kembali dari halaman bayar.
  // Sekaligus menjadi CADANGAN bila webhook Midtrans tidak sampai: kita tanya langsung ke Midtrans.
  async getPaymentStatus(userId: string, bookingId: string) {
    let booking = await this.bookingRepository.findOneBy({ id: bookingId, userId });
    if (!booking) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Pesanan tidak ditemukan');
    }

    let payment = await this.latestPayment(bookingId);

    if (
      booking.status === BookingStatus.PENDING_PAYMENT &&
      payment?.status === PaymentStatus.PENDING &&
      !this.gateway.isMock
    ) {
      const remote = await this.gateway.getTransactionStatus(payment.orderId);
      if (remote && typeof remote.transaction_status === 'string') {
        const mapped = mapMidtransStatus(remote.transaction_status, remote.fraud_status as string | undefined);
        await this.applyGatewayStatus(payment.id, mapped, remote);
        booking = (await this.bookingRepository.findOneBy({ id: bookingId, userId })) ?? booking;
        payment = await this.latestPayment(bookingId);
      }
    }

    return {
      bookingStatus: effectiveStatus(booking.status, booking.expiresAt),
      paymentStatus: payment ? (payment.status === PaymentStatus.SETTLEMENT ? 'PAID' : payment.status) : null,
      orderId: payment?.orderId ?? null,
      expiresAt: booking.expiresAt,
      paidAt: booking.paidAt,
      secondsLeft:
        booking.status === BookingStatus.PENDING_PAYMENT
          ? Math.max(0, Math.floor((booking.expiresAt.getTime() - Date.now()) / 1000))
          : null,
    };
  }

  // ============================================================
  //  WEBHOOK MIDTRANS  (POST /payments/midtrans/notification)
  // ============================================================
  // Midtrans memanggil alamat ini setelah pelanggan membayar. Siapa pun di internet bisa memanggilnya,
  // jadi langkah pertama WAJIB memeriksa tanda tangan (signature_key).
  async handleNotification(body: Record<string, unknown>) {
    for (const field of REQUIRED_FIELDS) {
      if (typeof body[field] !== 'string') {
        throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Format pemberitahuan tidak valid');
      }
    }

    if (!this.gateway.verifySignature(body)) {
      this.logger.warn(`Pemberitahuan dengan tanda tangan SALAH ditolak (order ${String(body.order_id)})`);
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.INVALID_SIGNATURE, 'Tanda tangan tidak valid');
    }

    const payment = await this.paymentRepository.findOneBy({ orderId: body.order_id as string });
    if (!payment) {
      // Tanda tangan valid tetapi transaksi tidak kita kenal (mis. tes dari dashboard Midtrans).
      // Dijawab 200 agar Midtrans tidak mengulang-ulang pengiriman.
      this.logger.warn(`Pemberitahuan untuk order tidak dikenal: ${String(body.order_id)}`);
      return { message: 'Diabaikan: transaksi tidak dikenal' };
    }

    const mapped = mapMidtransStatus(body.transaction_status as string, body.fraud_status as string | undefined);
    const result = await this.applyGatewayStatus(payment.id, mapped, body);

    return { message: result.changed ? 'Status pembayaran diperbarui' : 'Tidak ada perubahan', status: result.paymentStatus };
  }

  // Satu pintu untuk semua perubahan status pembayaran (webhook dan polling), IDEMPOTENT:
  // pemberitahuan yang sama diterima 2-3 kali tidak membuat perubahan ganda (TC-13).
  private async applyGatewayStatus(
    paymentId: string,
    mapped: PaymentStatus | null,
    raw: Record<string, unknown>,
  ): Promise<ApplyResult> {
    // Cari tahu trip & pesanan dulu TANPA kunci, supaya urutan kunci selalu: trip -> pesanan -> pembayaran.
    // Urutan yang sama dipakai pembatalan trip oleh Biro dan pembatalan oleh Wisatawan,
    // sehingga dua proses tidak pernah saling menunggu (deadlock).
    const pre = await this.paymentRepository.findOneBy({ id: paymentId });
    if (!pre) return { changed: false, paymentStatus: PaymentStatus.FAILED };
    const preBooking = await this.bookingRepository.findOneBy({ id: pre.bookingId });
    if (!preBooking) return { changed: false, paymentStatus: pre.status };

    return await this.dataSource.transaction(async (manager) => {
      const trip = await manager
        .getRepository(Trip)
        .findOne({ where: { id: preBooking.tripId }, lock: { mode: 'pessimistic_write' } });
      const booking = await manager
        .getRepository(Booking)
        .findOne({ where: { id: pre.bookingId }, lock: { mode: 'pessimistic_write' } });
      const paymentRepo = manager.getRepository(Payment);
      const payment = await paymentRepo.findOne({ where: { id: paymentId }, lock: { mode: 'pessimistic_write' } });
      if (!booking || !payment) return { changed: false, paymentStatus: pre.status };

      // signature_key tidak perlu disimpan
      const { signature_key: _ignored, ...stored } = raw;
      void _ignored;

      // Jenis pemberitahuan yang tidak kita proses (mis. refund): cukup dicatat
      if (mapped === null) {
        payment.rawNotification = stored;
        await paymentRepo.save(payment);
        return { changed: false, paymentStatus: payment.status };
      }

      if (mapped === PaymentStatus.SETTLEMENT) {
        // Sudah lunas sebelumnya -> pemberitahuan ulang diabaikan
        if (payment.status === PaymentStatus.SETTLEMENT) {
          return { changed: false, paymentStatus: payment.status };
        }

        // Jumlah yang dibayar harus sama dengan tagihan kita
        if (!this.amountMatches(raw.gross_amount, payment.amount)) {
          this.logger.error(`Jumlah pembayaran tidak cocok untuk ${payment.orderId}: dibayar ${String(raw.gross_amount)}, tagihan ${payment.amount}`);
          payment.rawNotification = stored;
          await paymentRepo.save(payment);
          return { changed: false, paymentStatus: payment.status };
        }

        payment.status = PaymentStatus.SETTLEMENT;
        payment.paidAt = new Date();
        payment.paymentMethod = typeof raw.payment_type === 'string' ? raw.payment_type.slice(0, 30) : null;
        payment.rawNotification = stored;
        await paymentRepo.save(payment);

        await this.onSettled(manager, booking, trip, payment);
        return { changed: true, paymentStatus: payment.status };
      }

      // Status lain hanya boleh mengubah pembayaran yang masih PENDING
      // (pembayaran yang sudah lunas tidak boleh "diturunkan").
      if (payment.status !== PaymentStatus.PENDING) {
        return { changed: false, paymentStatus: payment.status };
      }
      payment.rawNotification = stored;
      payment.status = mapped;
      await paymentRepo.save(payment);
      return { changed: mapped !== PaymentStatus.PENDING, paymentStatus: payment.status };
    });
  }

  // Uang sudah masuk. Apa yang terjadi pada pesanan bergantung pada keadaannya sekarang.
  private async onSettled(manager: EntityManager, booking: Booking, trip: Trip | null, payment: Payment) {
    // A. Normal: pesanan masih menunggu pembayaran
   if (booking.status === BookingStatus.PENDING_PAYMENT) {
      // Trip yang sudah CANCELLED atau COMPLETED tidak boleh menerima pelunasan baru
      const tripActive =
        !!trip &&
        (!trip.status || [TripStatus.PUBLISHED, TripStatus.CLOSED].includes(trip.status));

      let fits = tripActive;

      if (fits && booking.expiresAt.getTime() <= Date.now()) {
        const reserved = await this.seats.countReserved(booking.tripId, manager, booking.id);
        fits = reserved + booking.participantCount <= trip!.capacity;
      }

      if (fits) {
        await this.markPaid(manager, booking, trip, payment);
      } else {
        await this.markLatePayment(
          manager,
          booking,
          payment,
          booking.expiresAt.getTime() <= Date.now() ? BookingStatus.EXPIRED : BookingStatus.CANCELLED,
        );
      }
      return;
    }

    // B. Pembayaran ganda: pesanan sudah lunas tetapi ada pembayaran lain yang masuk
    if (booking.status === BookingStatus.PAID) {
      await this.logs.record(manager, {
        bookingId: booking.id,
        fromStatus: BookingStatus.PAID,
        toStatus: BookingStatus.PAID,
        note: `PEMBAYARAN GANDA ${payment.orderId} (Rp ${payment.amount}): perlu refund manual`,
      });
      this.logger.error(`Pembayaran ganda pada pesanan ${booking.bookingCode}: ${payment.orderId}`);
      return;
    }

    // C. Pesanan sudah hangus/dibatalkan tetapi uang masuk: kembalikan penuh, JANGAN menghidupkan pesanan
    await this.markLatePayment(manager, booking, payment, booking.status);
  }

  private async markPaid(manager: EntityManager, booking: Booking, trip: Trip | null, payment: Payment) {
    booking.status = BookingStatus.PAID;
    booking.paidAt = new Date();
    await manager.getRepository(Booking).save(booking);

    await this.logs.record(manager, {
      bookingId: booking.id,
      fromStatus: BookingStatus.PENDING_PAYMENT,
      toStatus: BookingStatus.PAID,
      note: `Lunas via ${payment.paymentMethod ?? 'Midtrans'} (${payment.orderId})`,
    });

    await this.notifications.create(
      {
        userId: booking.userId,
        type: NotificationType.PAYMENT_PAID,
        title: 'Pembayaran berhasil',
        body: `Kode booking Anda ${booking.bookingCode}. Tunjukkan kode ini kepada Biro saat berkumpul.`,
        refType: NotificationRefType.BOOKING,
        refId: booking.id,
      },
      manager,
    );

    const bureau = trip ? await manager.getRepository(Bureau).findOneBy({ id: trip.bureauId }) : null;
    if (bureau && trip) {
      await this.notifications.create(
        {
          userId: bureau.userId,
          type: NotificationType.BOOKING_NEW,
          title: 'Peserta baru',
          body: `${booking.participantCount} peserta baru telah membayar untuk "${trip.title}".`,
          refType: NotificationRefType.BOOKING,
          refId: booking.id,
        },
        manager,
      );

      // Konfirmasi otomatis ke chat Biro. Dibungkus transaksi bersarang (SAVEPOINT): kalau pesan chat
      // gagal dibuat, hanya pesan itu yang dibatalkan. Pembayaran yang sudah masuk TIDAK ikut gagal.
      if (this.chat) {
        try {
          await manager.transaction((nested) =>
            this.chat!.postBookingConfirmation(nested, {
              touristId: booking.userId,
              bureauId: bureau.id,
              tripId: trip.id,
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              tripTitle: trip.title,
              participantCount: booking.participantCount,
            }),
          );
        } catch (error) {
          this.logger.warn(`Pesan konfirmasi chat gagal dibuat untuk ${booking.bookingCode}: ${(error as Error).message}`);
        }
      }
    }
  }

  // Pembayaran masuk setelah pesanan tidak aktif: tandai refund 100% untuk diproses Admin
  private async markLatePayment(
    manager: EntityManager,
    booking: Booking,
    payment: Payment,
    toStatus: BookingStatus,
  ) {
    const fromStatus = booking.status;
    booking.status = toStatus;

    // Jangan menimpa refund yang sudah berjalan (mis. pesanan lunas yang dibatalkan Wisatawan)
    if (booking.refundStatus === RefundStatus.NONE) {
      booking.refundAmount = booking.totalAmount;
      booking.refundStatus = RefundStatus.PENDING;
    }
    await manager.getRepository(Booking).save(booking);

    await this.logs.record(manager, {
      bookingId: booking.id,
      fromStatus,
      toStatus,
      note: `Pembayaran ${payment.orderId} masuk setelah pesanan tidak aktif: refund 100% menunggu Admin`,
    });

    await this.notifications.create(
      {
        userId: booking.userId,
        type: NotificationType.REFUND_UPDATE,
        title: 'Pembayaran diterima setelah pesanan hangus',
        body: 'Pesanan Anda sudah tidak aktif, sehingga seluruh pembayaran akan dikembalikan. Admin akan menghubungi Anda.',
        refType: NotificationRefType.BOOKING,
        refId: booking.id,
      },
      manager,
    );
  }

  // Midtrans mengirim jumlah bulat ("850000.00"); tagihan kita bisa memuat sen, jadi dibulatkan.
  private amountMatches(grossAmount: unknown, billed: number): boolean {
    const paid = parseFloat(String(grossAmount));
    return Number.isFinite(paid) && Math.abs(paid - Math.round(billed)) < 1;
  }

  private async latestPayment(bookingId: string): Promise<Payment | null> {
    return await this.paymentRepository.findOne({ where: { bookingId }, order: { createdAt: 'DESC' } });
  }
}
