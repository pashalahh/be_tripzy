import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { Booking } from '../../bookings/entities/booking.entity.js';

// Rating 1-5 setelah trip selesai, satu kali per booking (Kamus Data tabel 19).
@Entity({ name: 'ratings' })
@Unique('UQ_ratings_booking', ['bookingId'])
@Index('IDX_ratings_hidden_created', ['isHidden', 'createdAt'])
@Check('CHK_ratings_score', '"score" BETWEEN 1 AND 5')
@Check('CHK_ratings_reply', '"reply" IS NULL OR char_length("reply") BETWEEN 1 AND 500')
export class Rating {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Booking, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking: Relation<Booking>;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @Column({ type: 'smallint' })
  score: number;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  // Balasan Biro (satu per ulasan, boleh diubah/dihapus oleh Biro pemilik trip)
  @Column({ type: 'text', nullable: true })
  reply: string | null;

  @Column({ name: 'replied_at', type: 'timestamptz', nullable: true })
  repliedAt: Date | null;

  // true = disembunyikan (kata kasar otomatis, atau moderasi Admin)
  @Column({ name: 'is_hidden', type: 'boolean', default: false })
  isHidden: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
