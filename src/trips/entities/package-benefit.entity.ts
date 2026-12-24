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
import { Trip } from './trip.entity.js';

// Benefit yang didapat peserta (diketik bebas Biro). Dimiliki oleh SATU trip ATAU SATU penawaran.
@Entity({ name: 'package_benefits' })
@Index('IDX_package_benefits_trip', ['tripId'])
@Index('IDX_package_benefits_offer', ['offerId'])
@Check(
  'CHK_package_benefits_one_owner',
  `("trip_id" IS NOT NULL AND "offer_id" IS NULL) OR ("trip_id" IS NULL AND "offer_id" IS NOT NULL)`,
)
export class PackageBenefit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Trip, (trip) => trip.benefits, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Relation<Trip> | null;

  @Column({ name: 'trip_id', type: 'uuid', nullable: true })
  tripId: string | null;

  // FK ke trip_offers.id ditambahkan saat modul Penawaran dibuat (tabelnya belum ada).
  @Column({ name: 'offer_id', type: 'uuid', nullable: true })
  offerId: string | null;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
