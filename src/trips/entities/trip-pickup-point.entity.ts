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
import { PickupPointType } from '../enums/pickup-point-type.enum.js';
import { Trip } from './trip.entity.js';

// Titik jemput (PICKUP) dan titik turun (DROPOFF). Satu trip boleh punya banyak titik.
@Entity({ name: 'trip_pickup_points' })
@Index('IDX_trip_pickup_points_trip', ['tripId'])
@Check('CHK_trip_pickup_points_type', `"type" IN ('PICKUP', 'DROPOFF')`)
export class TripPickupPoint {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Trip, (trip) => trip.pickupPoints, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Relation<Trip>;

  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @Column({ type: 'varchar', length: 10 })
  type: PickupPointType;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ name: 'map_url', type: 'varchar', length: 255, nullable: true })
  mapUrl: string | null;

  @Column({ name: 'pickup_time', type: 'time', nullable: true })
  pickupTime: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
