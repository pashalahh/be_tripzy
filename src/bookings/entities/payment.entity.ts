import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer.js';
import { PaymentStatus } from '../enums/booking.enums.js';
import { Booking } from './booking.entity.js';

@Entity({ name: 'payments' })
@Index('IDX_payments_booking_id', ['bookingId'])
@Check('CHK_payments_status', `"status" IN ('PENDING', 'SETTLEMENT', 'EXPIRED', 'FAILED', 'REFUNDED')`)
@Check('CHK_payments_amount', '"amount" > 0')
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Booking, (booking) => booking.payments, { nullable: false })
  @JoinColumn({ name: 'booking_id' })
  booking: Relation<Booking>;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  // ID transaksi yang dikirim ke Midtrans. Unik; satu pesanan bisa punya beberapa percobaan bayar.
  @Column({ name: 'order_id', type: 'varchar', length: 50, unique: true })
  orderId: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({
    name: 'platform_fee',
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  platformFee: number;

  // Token Snap: dipakai aplikasi untuk membuka halaman bayar Midtrans
  @Column({ name: 'snap_token', type: 'varchar', length: 100, nullable: true })
  snapToken: string | null;

  @Column({ name: 'payment_method', type: 'varchar', length: 30, nullable: true })
  paymentMethod: string | null;

  @Column({ type: 'varchar', length: 12, default: PaymentStatus.PENDING })
  status: PaymentStatus;

  // Salinan pemberitahuan terakhir dari Midtrans (tanpa signature_key) untuk bukti/audit
  @Column({ name: 'raw_notification', type: 'jsonb', nullable: true })
  rawNotification: Record<string, unknown> | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
