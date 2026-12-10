import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { Trip } from '../../trips/entities/trip.entity.js';
import { TripPickupPoint } from '../../trips/entities/trip-pickup-point.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { decimalTransformer } from '../../common/transformers/decimal.transformer.js';
import { BookingStatus, RefundStatus } from '../enums/booking.enums.js';
import { BookingPassenger } from './booking-passenger.entity.js';
import { Payment } from './payment.entity.js';

@Entity({ name: 'bookings' })
// Menghitung kursi terpakai per trip (dipanggil di setiap pemesanan) -> harus cepat
@Index('IDX_bookings_trip_status_expires', ['tripId', 'status', 'expiresAt'])
@Index('IDX_bookings_user_created', ['userId', 'createdAt'])
// Dipakai penjadwal "hangus otomatis" setiap menit
@Index('IDX_bookings_status_expires', ['status', 'expiresAt'])
@Check('CHK_bookings_status', `"status" IN ('PENDING_PAYMENT', 'PAID', 'EXPIRED', 'CANCELLED')`)
@Check('CHK_bookings_refund_status', `"refund_status" IN ('NONE', 'PENDING', 'REFUNDED')`)
@Check('CHK_bookings_participant_count', '"participant_count" >= 1')
@Check('CHK_bookings_total_amount', '"total_amount" > 0')
@Check(
  'CHK_bookings_refund_amount',
  '"refund_amount" IS NULL OR ("refund_amount" >= 0 AND "refund_amount" <= "total_amount")',
)
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Kode yang ditunjukkan Wisatawan ke Biro di lapangan, contoh TRZ-20261212-K7M2QA
  @Column({ name: 'booking_code', type: 'varchar', length: 20, unique: true })
  bookingCode: string;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => Trip, { nullable: false })
  @JoinColumn({ name: 'trip_id' })
  trip: Relation<Trip>;

  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  // Titik jemput yang dipilih. Titik yang sudah dipakai pesanan tidak boleh dihapus (FK).
  @ManyToOne(() => TripPickupPoint, { nullable: true })
  @JoinColumn({ name: 'pickup_point_id' })
  pickupPoint: Relation<TripPickupPoint> | null;

  @Column({ name: 'pickup_point_id', type: 'uuid', nullable: true })
  pickupPointId: string | null;

  @Column({ name: 'participant_count', type: 'smallint' })
  participantCount: number;

  // Harga dihitung SERVER (harga trip x jumlah peserta), tidak pernah dari kiriman klien
  @Column({ name: 'total_amount', type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  totalAmount: number;

  @Column({ type: 'varchar', length: 16, default: BookingStatus.PENDING_PAYMENT })
  status: BookingStatus;

  // Batas bayar = waktu dibuat + 12 jam. Lewat batas ini kursi otomatis kembali tersedia.
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ name: 'cancel_reason', type: 'text', nullable: true })
  cancelReason: string | null;

  @Column({
    name: 'refund_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  refundAmount: number | null;

  @Column({ name: 'refund_status', type: 'varchar', length: 12, default: RefundStatus.NONE })
  refundStatus: RefundStatus;

  // Rekening/e-wallet tujuan refund. Sensitif: hanya Admin yang boleh melihat.
  // ----- Refund otomatis lewat API Midtrans -----
  // Berapa kali percobaan refund otomatis sudah dilakukan (setelah batas tertentu, diserahkan ke Admin).
  @Column({ name: 'refund_attempts', type: 'smallint', default: 0 })
  refundAttempts: number;

  // "Sewa" sementara: selama terisi (kurang dari 5 menit lalu) refund sedang diproses, proses lain melewati.
  @Column({ name: 'refund_processing_at', type: 'timestamptz', nullable: true })
  refundProcessingAt: Date | null;

  @Column({ name: 'refund_last_error', type: 'varchar', length: 255, nullable: true })
  refundLastError: string | null;

  @Column({ name: 'refund_account', type: 'text', nullable: true })
  refundAccount: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @OneToMany(() => BookingPassenger, (passenger) => passenger.booking)
  passengers: Relation<BookingPassenger[]>;

  @OneToMany(() => Payment, (payment) => payment.booking)
  payments: Relation<Payment[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
