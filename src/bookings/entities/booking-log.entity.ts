import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { User } from '../../user/entities/user.entity.js';
import { BookingStatus } from '../enums/booking.enums.js';
import { Booking } from './booking.entity.js';

// Riwayat setiap perubahan status pesanan. Hanya ditambah dan dibaca (tidak diubah/dihapus).
@Entity({ name: 'booking_logs' })
@Index('IDX_booking_logs_created', ['createdAt'])
@Index('IDX_booking_logs_booking_created', ['bookingId', 'createdAt'])
export class BookingLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Booking, { nullable: false })
  @JoinColumn({ name: 'booking_id' })
  booking: Relation<Booking>;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  // Siapa yang mengubah. Kosong = sistem (penjadwal, webhook Midtrans).
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'actor_id' })
  actor: Relation<User> | null;

  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId: string | null;

  @Column({ name: 'from_status', type: 'varchar', length: 16, nullable: true })
  fromStatus: BookingStatus | null;

  @Column({ name: 'to_status', type: 'varchar', length: 16 })
  toStatus: BookingStatus;

  @Column({ type: 'varchar', length: 255, nullable: true })
  note: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
