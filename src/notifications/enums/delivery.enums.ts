export enum DeliveryChannel {
  EMAIL = 'EMAIL',
  PUSH = 'PUSH',
}

// PENDING -> SENT | FAILED (setelah beberapa kali coba) | SKIPPED (kanal tidak aktif / tidak ada tujuan)
export enum DeliveryStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}
