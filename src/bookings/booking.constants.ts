// Aturan bisnis booking (PRD BR-02, BR-04, BR-05). Dikumpulkan di satu tempat agar mudah dicari.

// Batas waktu bayar setelah pesanan dibuat. Bisa diubah lewat BOOKING_PAYMENT_HOURS (hanya untuk tes).
export const DEFAULT_PAYMENT_HOURS = 12;

// Jumlah peserta maksimal dalam satu pesanan (mencegah satu orang "menahan" banyak kursi sekaligus)
// Dinaikkan ke 50 (kapasitas bus terbesar) agar pemesanan GRUP didukung. Kursi tetap dijaga kunci trip + batas bayar.
export const MAX_PARTICIPANTS_PER_BOOKING = 50;
// Di atas jumlah ini pesanan dianggap grup: pemesan cukup mengisi sebagian data peserta, sisanya bisa dilengkapi kemudian
export const GROUP_BOOKING_THRESHOLD = 10;

// Pembatalan oleh Wisatawan: boleh sampai H-7 (7 hari sebelum berangkat), refund 50% (BR-04)
export const CANCEL_DEADLINE_DAYS = 7;
export const REFUND_PERCENT = 50;

// Huruf pada kode booking: tanpa O/0 dan I/1/L agar mudah dibaca/disebutkan di lapangan
export const BOOKING_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const BOOKING_CODE_SUFFIX_LENGTH = 6;
