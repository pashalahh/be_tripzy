import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { Bureau } from '../../bureaus/entities/bureau.entity.js';
import { VehicleType } from '../../vehicle_types/entities/vehicle-type.entity.js';
import { TripRequest } from './trip-request.entity.js';
import { TripOfferStatus } from '../enums/trip-request.enums.js';
import { decimalTransformer } from '../../common/transformers/decimal.transformer.js';

const STATUSES = Object.values(TripOfferStatus).map((v) => `'${v}'`).join(', ');

// Penawaran Biro untuk sebuah Request Trip (Kamus Data tabel 21). Satu Biro satu penawaran per request.
@Entity({ name: 'trip_offers' })
@Unique('UQ_trip_offers_request_bureau', ['requestId', 'bureauId'])
@Index('IDX_trip_offers_bureau_status', ['bureauId', 'status'])
@Check('CHK_trip_offers_status', `"status" IN (${STATUSES})`)
@Check('CHK_trip_offers_price', '"price_per_person" > 0')
export class TripOffer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => TripRequest, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'request_id' })
  request: Relation<TripRequest>;

  @Column({ name: 'request_id', type: 'uuid' })
  requestId: string;

  @ManyToOne(() => Bureau, { nullable: false })
  @JoinColumn({ name: 'bureau_id' })
  bureau: Relation<Bureau>;

  @Column({ name: 'bureau_id', type: 'uuid' })
  bureauId: string;

  @ManyToOne(() => VehicleType, { nullable: false })
  @JoinColumn({ name: 'vehicle_type_id' })
  vehicleType: Relation<VehicleType>;

  @Column({ name: 'vehicle_type_id', type: 'uuid' })
  vehicleTypeId: string;

  @Column({ name: 'price_per_person', type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  pricePerPerson: number;

  @Column({ type: 'jsonb' })
  facilities: string[];

  @Column({ type: 'text' })
  description: string;

  @Column({ name: 'rundown_image_path', type: 'varchar', length: 255, nullable: true })
  rundownImagePath: string | null;

  @Column({ name: 'contact_name', type: 'varchar', length: 100 })
  contactName: string;

  @Column({ name: 'contact_phone', type: 'varchar', length: 20 })
  contactPhone: string;

  @Column({ type: 'varchar', length: 12, default: TripOfferStatus.SUBMITTED })
  status: TripOfferStatus;

  @Column({ name: 'revision_count', type: 'smallint', default: 0 })
  revisionCount: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
