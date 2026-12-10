import { mapMidtransStatus } from './payment-status.util.js';
import { PaymentStatus } from './enums/booking.enums.js';

describe('mapMidtransStatus', () => {
  it('settlement dan capture(accept) -> lunas', () => {
    expect(mapMidtransStatus('settlement')).toBe(PaymentStatus.SETTLEMENT);
    expect(mapMidtransStatus('capture', 'accept')).toBe(PaymentStatus.SETTLEMENT);
  });

  it('capture(challenge) masih ditahan Midtrans -> belum lunas', () => {
    expect(mapMidtransStatus('capture', 'challenge')).toBe(PaymentStatus.PENDING);
  });

  it('pending -> PENDING; expire -> EXPIRED; deny/cancel/failure -> FAILED', () => {
    expect(mapMidtransStatus('pending')).toBe(PaymentStatus.PENDING);
    expect(mapMidtransStatus('expire')).toBe(PaymentStatus.EXPIRED);
    for (const s of ['deny', 'cancel', 'failure']) expect(mapMidtransStatus(s)).toBe(PaymentStatus.FAILED);
  });

  it('status lain (refund, dst.) diabaikan', () => {
    expect(mapMidtransStatus('refund')).toBeNull();
    expect(mapMidtransStatus('chargeback')).toBeNull();
    expect(mapMidtransStatus('apa-saja')).toBeNull();
  });
});
