import { ErrorCode } from '../common/constants/error-code.constant.js';
import { shiftDateOnly } from '../common/utils/wib-date.util.js';
import { CANCEL_DEADLINE_DAYS, REFUND_PERCENT } from './booking.constants.js';
import { BookingStatus } from './enums/booking.enums.js';

// ============ Aturan pembatalan oleh Wisatawan (BR-04) ============
// Fungsi MURNI (tanpa database) supaya aturan penting ini mudah dibaca dan dites.
export interface CancellationInput {
  status: BookingStatus;
  // Pesanan belum dibayar yang batas bayarnya sudah lewat dianggap hangus
  paymentWindowOver: boolean;
  totalAmount: number;
  departureDate: string; // YYYY-MM-DD
  anyCheckedIn: boolean;
  today: string; // YYYY-MM-DD menurut jam Jakarta
}

export interface CancellationPolicy {
  allowed: boolean;
  // Terisi jika tidak boleh
  code?: ErrorCode;
  reason?: string;
  refundPercent: number;
  refundAmount: number;
  // Hari terakhir pembatalan berefund (H-7). Hanya relevan untuk pesanan lunas.
  deadlineDate: string;
}

export function evaluateCancellation(input: CancellationInput): CancellationPolicy {
  const deadlineDate = shiftDateOnly(input.departureDate, -CANCEL_DEADLINE_DAYS);
  const none = { refundPercent: 0, refundAmount: 0, deadlineDate };

  if (input.status === BookingStatus.PENDING_PAYMENT) {
    if (input.paymentWindowOver) {
      return { ...none, allowed: false, code: ErrorCode.BOOKING_EXPIRED, reason: 'Pesanan sudah hangus karena melewati batas pembayaran' };
    }
    // Belum bayar: batal bebas, tidak ada uang yang perlu dikembalikan
    return { ...none, allowed: true };
  }

  if (input.status === BookingStatus.PAID) {
    if (input.anyCheckedIn) {
      return {
        ...none,
        allowed: false,
        code: ErrorCode.ALREADY_CHECKED_IN,
        reason: 'Pesanan tidak dapat dibatalkan karena ada peserta yang sudah check-in',
      };
    }
    // Contoh berangkat 20 Des: batas = 13 Des. Tanggal 13 masih boleh, tanggal 14 sudah tidak.
    if (input.today > deadlineDate) {
      return {
        ...none,
        allowed: false,
        code: ErrorCode.CANCELLATION_PAST_DEADLINE,
        reason: `Pembatalan hanya bisa sampai H-${CANCEL_DEADLINE_DAYS} (${deadlineDate}). Hubungi Biro untuk bantuan.`,
      };
    }
    return {
      allowed: true,
      refundPercent: REFUND_PERCENT,
      refundAmount: Math.round(input.totalAmount * REFUND_PERCENT) / 100,
      deadlineDate,
    };
  }

  return {
    ...none,
    allowed: false,
    code: ErrorCode.BOOKING_STATUS_INVALID,
    reason: 'Pesanan ini sudah dibatalkan atau hangus',
  };
}

// Status yang dilihat pengguna: pesanan belum dibayar yang batasnya lewat dianggap EXPIRED
// walau penjadwal belum sempat mengubah barisnya (maksimal telat 1 menit).
export function effectiveStatus(
  status: BookingStatus,
  expiresAt: Date,
  now: Date = new Date(),
): BookingStatus {
  return status === BookingStatus.PENDING_PAYMENT && expiresAt.getTime() <= now.getTime()
    ? BookingStatus.EXPIRED
    : status;
}
