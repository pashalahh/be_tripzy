import { In, type EntityManager } from 'typeorm';
import { Booking } from './entities/booking.entity.js';
import { BookingLog } from './entities/booking-log.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, PaymentStatus, RefundStatus } from './enums/booking.enums.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';

// BR-06: saat Biro membatalkan trip, SEMUA pesanan ikut dibatalkan dalam transaction yang sama
// dengan pembatalan trip itu sendiri.
//   - sudah lunas (PAID)        -> refund 100% (status refund PENDING, Admin yang memproses)
//   - belum bayar (PENDING_PAYMENT) -> dibatalkan, kursi dilepas
// Dipanggil dari BureauTripsService.cancel() SETELAH baris trip terkunci. Urutan kunci:
// trip -> pesanan, sama dengan webhook pembayaran, sehingga tidak ada deadlock.
// Fungsi biasa (bukan service) agar TripsModule tidak perlu mengimpor BookingsModule.
export async function cancelBookingsOfCancelledTrip(
  manager: EntityManager,
  trip: { id: string; title: string },
  notifications: NotificationsService,
): Promise<{ cancelled: number; refundsPending: number }> {
  const bookings = await manager.getRepository(Booking).find({
    where: { tripId: trip.id, status: In([BookingStatus.PENDING_PAYMENT, BookingStatus.PAID]) },
    lock: { mode: 'pessimistic_write' },
  });
  if (bookings.length === 0) return { cancelled: 0, refundsPending: 0 };

  const bookingRepo = manager.getRepository(Booking);
  const logRepo = manager.getRepository(BookingLog);
  let refundsPending = 0;

  for (const booking of bookings) {
    const wasPaid = booking.status === BookingStatus.PAID;
    const fromStatus = booking.status;

    booking.status = BookingStatus.CANCELLED;
    booking.cancelledAt = new Date();
    booking.cancelReason = 'Trip dibatalkan oleh Biro';
    if (wasPaid) {
      booking.refundAmount = booking.totalAmount; // 100%
      booking.refundStatus = RefundStatus.PENDING;
      refundsPending += 1;
    }
    await bookingRepo.save(booking);

    await logRepo.save(
      logRepo.create({
        bookingId: booking.id,
        actorId: null,
        fromStatus,
        toStatus: BookingStatus.CANCELLED,
        note: wasPaid
          ? `Trip dibatalkan Biro: refund 100% (Rp ${booking.totalAmount}) menunggu Admin`
          : 'Trip dibatalkan Biro (belum dibayar)',
      }),
    );

    await notifications.create(
      {
        userId: booking.userId,
        type: NotificationType.BOOKING_CANCELLED,
        title: 'Trip dibatalkan oleh Biro',
        body: wasPaid
          ? `Trip "${trip.title}" dibatalkan. Pembayaran Anda akan dikembalikan 100%, Admin akan menghubungi Anda.`
          : `Trip "${trip.title}" dibatalkan, pesanan Anda otomatis dibatalkan.`,
        refType: NotificationRefType.BOOKING,
        refId: booking.id,
      },
      manager,
    );
  }

  // Tagihan yang masih menggantung ditutup. Jika pelanggan sempat membayar belakangan,
  // PaymentsService mengubahnya menjadi refund 100% (tidak ada uang yang hilang).
  await manager
    .getRepository(Payment)
    .update(
      { bookingId: In(bookings.map((b) => b.id)), status: PaymentStatus.PENDING },
      { status: PaymentStatus.EXPIRED },
    );

  return { cancelled: bookings.length, refundsPending };
}
