import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity.js';
import { Destination } from '../../destinations/entities/destination.entity.js';
import { VehicleType } from '../../vehicle_types/entities/vehicle-type.entity.js';
import { TripRequestStatus } from '../enums/trip-request.enums.js';

const STATUSES = Object.values(TripRequestStatus).map((v) => `'${v}'`).join(', ');

// Request Trip dari Wisatawan (Kamus Data tabel 20)
@Entity({ name: 'trip_requests' })
@Index('IDX_trip_requests_status_expires', ['status', 'expiresAt'])
@Index('IDX_trip_requests_user', ['userId', 'createdAt'])
@Check('CHK_trip_requests_status', `"status" IN (${STATUSES})`)
@Check('CHK_trip_requests_people', '"people_count" >= 1')
@Check('CHK_trip_requests_duration', '"duration_days" >= 1')
export class TripRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => Destination, { nullable: false })
  @JoinColumn({ name: 'destination_id' })
  destination: Relation<Destination>;

  @Column({ name: 'destination_id', type: 'uuid' })
  destinationId: string;

  @ManyToOne(() => VehicleType, { nullable: true })
  @JoinColumn({ name: 'vehicle_type_id' })
  vehicleType: Relation<VehicleType> | null;

  @Column({ name: 'vehicle_type_id', type: 'uuid', nullable: true })
  vehicleTypeId: string | null;

  @Column({ name: 'people_count', type: 'smallint' })
  peopleCount: number;

  @Column({ name: 'duration_days', type: 'smallint' })
  durationDays: number;

  @Column({ name: 'start_date', type: 'date' })
  startDate: string;

  @Column({ type: 'jsonb', nullable: true })
  places: string[] | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'varchar', length: 10, default: TripRequestStatus.OPEN })
  status: TripRequestStatus;

  // Otomatis = start_date dikurangi 3 hari
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
