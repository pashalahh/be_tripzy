import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity.js';
import { Bureau } from '../../bureaus/entities/bureau.entity.js';
import { Trip } from '../../trips/entities/trip.entity.js';

// Satu percakapan untuk setiap pasangan Wisatawan dan Biro (Kamus Data tabel 25)
@Entity({ name: 'conversations' })
@Unique('UQ_conversations_tourist_bureau', ['touristId', 'bureauId'])
@Index('IDX_conversations_tourist_last', ['touristId', 'lastMessageAt'])
@Index('IDX_conversations_bureau_last', ['bureauId', 'lastMessageAt'])
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'tourist_id' })
  tourist: Relation<User>;

  @Column({ name: 'tourist_id', type: 'uuid' })
  touristId: string;

  @ManyToOne(() => Bureau, { nullable: false })
  @JoinColumn({ name: 'bureau_id' })
  bureau: Relation<Bureau>;

  @Column({ name: 'bureau_id', type: 'uuid' })
  bureauId: string;

  @ManyToOne(() => Trip, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'trip_id' })
  trip: Relation<Trip> | null;

  @Column({ name: 'trip_id', type: 'uuid', nullable: true })
  tripId: string | null;

  @Column({ name: 'last_message_at', type: 'timestamptz', nullable: true })
  lastMessageAt: Date | null;

  @Column({ name: 'tourist_last_read_at', type: 'timestamptz', nullable: true })
  touristLastReadAt: Date | null;

  @Column({ name: 'bureau_last_read_at', type: 'timestamptz', nullable: true })
  bureauLastReadAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
