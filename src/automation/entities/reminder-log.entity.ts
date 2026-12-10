import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { Booking } from '../../bookings/entities/booking.entity.js';
import { ReminderKind } from '../enums/reminder-kind.enum.js';

// Catatan pengingat yang sudah dikirim. UNIQUE (booking, jenis) = pengingat yang sama
// tidak mungkin terkirim dua kali walau penjadwal jalan berulang atau ada beberapa salinan aplikasi.
@Entity({ name: 'reminder_logs' })
@Unique('UQ_reminder_logs_booking_kind', ['bookingId', 'kind'])
@Check('CHK_reminder_logs_kind', `"kind" IN ('H7', 'H3', 'H1')`)
export class ReminderLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Booking, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking: Relation<Booking>;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @Column({ type: 'varchar', length: 2 })
  kind: ReminderKind;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
