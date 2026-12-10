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
  UpdateDateColumn,
} from 'typeorm';
import { Booking } from './booking.entity.js';

@Entity({ name: 'booking_passengers' })
@Index('IDX_booking_passengers_booking_id', ['bookingId'])
@Check(
  'CHK_booking_passengers_checkin',
  '("is_checked_in" = false AND "checked_in_at" IS NULL) OR ("is_checked_in" = true AND "checked_in_at" IS NOT NULL)',
)
export class BookingPassenger {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Booking, (booking) => booking.passengers, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking: Relation<Booking>;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @Column({ name: 'full_name', type: 'varchar', length: 100 })
  fullName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  // Dicentang Biro saat peserta hadir di titik kumpul (FR-B07)
  @Column({ name: 'is_checked_in', type: 'boolean', default: false })
  isCheckedIn: boolean;

  @Column({ name: 'checked_in_at', type: 'timestamptz', nullable: true })
  checkedInAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
