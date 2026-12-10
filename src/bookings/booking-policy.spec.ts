import { evaluateCancellation, effectiveStatus } from './booking-policy.js';
import { BookingStatus } from './enums/booking.enums.js';

// Mengikuti PRD: TC-11 (pembatalan H-8, H-7, H-6) dan BR-04 (refund 50%)
describe('evaluateCancellation', () => {
  const paid = (over: Record<string, unknown> = {}) =>
    evaluateCancellation({
      status: BookingStatus.PAID,
      paymentWindowOver: false,
      totalAmount: 1_700_000,
      departureDate: '2026-12-20',
      anyCheckedIn: false,
      today: '2026-12-12',
      ...over,
    });

  it('H-8: boleh, refund 50%', () => {
    const result = paid({ today: '2026-12-12' });

    expect(result.allowed).toBe(true);
    expect(result.refundPercent).toBe(50);
    expect(result.refundAmount).toBe(850_000);
  });

  it('H-7 (hari terakhir): masih boleh', () => {
    expect(paid({ today: '2026-12-13' }).allowed).toBe(true);
  });

  it('H-6: ditolak dengan kode CANCELLATION_PAST_DEADLINE', () => {
    const result = paid({ today: '2026-12-14' });

    expect(result.allowed).toBe(false);
    expect(result.code).toBe('CANCELLATION_PAST_DEADLINE');
    expect(result.refundAmount).toBe(0);
  });

  it('berangkat awal bulan: batas H-7 melewati pergantian bulan dengan benar', () => {
    const result = paid({ departureDate: '2026-12-03', today: '2026-11-26' });

    expect(result.allowed).toBe(true);
    expect(result.deadlineDate).toBe('2026-11-26');
    expect(paid({ departureDate: '2026-12-03', today: '2026-11-27' }).allowed).toBe(false);
  });

  it('pembulatan refund 50% ke 2 desimal', () => {
    expect(paid({ totalAmount: 100000.55 }).refundAmount).toBe(50000.28);
  });

  it('peserta sudah check-in: tidak boleh batal', () => {
    const result = paid({ anyCheckedIn: true });

    expect(result.allowed).toBe(false);
    expect(result.code).toBe('ALREADY_CHECKED_IN');
  });

  it('belum bayar: batal bebas tanpa refund', () => {
    const result = evaluateCancellation({
      status: BookingStatus.PENDING_PAYMENT,
      paymentWindowOver: false,
      totalAmount: 850_000,
      departureDate: '2026-12-20',
      anyCheckedIn: false,
      today: '2026-12-19', // bahkan mendekati hari-H, belum bayar tetap boleh batal
    });

    expect(result.allowed).toBe(true);
    expect(result.refundAmount).toBe(0);
  });

  it('belum bayar tetapi batas bayar sudah lewat: dianggap hangus', () => {
    const result = evaluateCancellation({
      status: BookingStatus.PENDING_PAYMENT,
      paymentWindowOver: true,
      totalAmount: 1,
      departureDate: '2026-12-20',
      anyCheckedIn: false,
      today: '2026-12-01',
    });

    expect(result.allowed).toBe(false);
    expect(result.code).toBe('BOOKING_EXPIRED');
  });

  it('sudah dibatalkan/hangus: ditolak', () => {
    for (const status of [BookingStatus.CANCELLED, BookingStatus.EXPIRED]) {
      const result = evaluateCancellation({
        status,
        paymentWindowOver: false,
        totalAmount: 1,
        departureDate: '2026-12-20',
        anyCheckedIn: false,
        today: '2026-12-01',
      });
      expect(result.allowed).toBe(false);
      expect(result.code).toBe('BOOKING_STATUS_INVALID');
    }
  });
});

describe('effectiveStatus', () => {
  const now = new Date('2026-12-01T12:00:00Z');

  it('belum dibayar dan batas lewat -> EXPIRED walau barisnya belum diubah penjadwal', () => {
    expect(effectiveStatus(BookingStatus.PENDING_PAYMENT, new Date('2026-12-01T11:59:59Z'), now)).toBe(
      BookingStatus.EXPIRED,
    );
  });

  it('belum dibayar dan batas belum lewat -> tetap menunggu', () => {
    expect(effectiveStatus(BookingStatus.PENDING_PAYMENT, new Date('2026-12-01T12:00:01Z'), now)).toBe(
      BookingStatus.PENDING_PAYMENT,
    );
  });

  it('status lain tidak berubah', () => {
    expect(effectiveStatus(BookingStatus.PAID, new Date('2020-01-01'), now)).toBe(BookingStatus.PAID);
  });
});
