// Status pesanan. Perubahan yang diizinkan:
//   PENDING_PAYMENT -> PAID | EXPIRED | CANCELLED
//   PAID            -> CANCELLED
// EXPIRED dan CANCELLED adalah status akhir.
export enum BookingStatus {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  PAID = 'PAID',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

// Status pengembalian dana (refund) pada pesanan
export enum RefundStatus {
  NONE = 'NONE',
  PENDING = 'PENDING',
  REFUNDED = 'REFUNDED',
}

// Status pembayaran di tabel payments (SETTLEMENT = lunas, ditampilkan ke aplikasi sebagai PAID)
export enum PaymentStatus {
  PENDING = 'PENDING',
  SETTLEMENT = 'SETTLEMENT',
  EXPIRED = 'EXPIRED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

// Tab "Pesanan Saya" (FR-W08)
export enum BookingTab {
  WAITING = 'WAITING', // menunggu pembayaran
  ACTIVE = 'ACTIVE', // lunas, trip belum selesai
  DONE = 'DONE', // lunas, trip sudah selesai
  CANCELLED = 'CANCELLED', // dibatalkan atau hangus
}
