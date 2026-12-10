import { PaymentStatus } from './enums/booking.enums.js';

// Mengubah status dari Midtrans (transaction_status) menjadi status di aplikasi kita.
// Hasil null = pemberitahuan yang sengaja DIABAIKAN (mis. refund; refund kita tangani manual lewat Admin).
//   capture + fraud accept -> lunas (kartu kredit);  capture + challenge -> masih ditahan Midtrans
export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string,
): PaymentStatus | null {
  switch (transactionStatus) {
    case 'settlement':
      return PaymentStatus.SETTLEMENT;
    case 'capture':
      return fraudStatus === 'challenge' ? PaymentStatus.PENDING : PaymentStatus.SETTLEMENT;
    case 'pending':
      return PaymentStatus.PENDING;
    case 'deny':
    case 'cancel':
    case 'failure':
      return PaymentStatus.FAILED;
    case 'expire':
      return PaymentStatus.EXPIRED;
    default:
      return null;
  }
}
