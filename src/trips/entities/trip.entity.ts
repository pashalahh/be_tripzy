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
import { Bureau } from '../../bureaus/entities/bureau.entity.js';
import { Destination } from '../../destinations/entities/destination.entity.js';
import { VehicleType } from '../../vehicle_types/entities/vehicle-type.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { decimalTransformer } from '../../common/transformers/decimal.transformer.js';
import { TripStatus } from '../enums/trip-status.enum.js';
import { TripCategory } from './trip-category.entity.js';
import { TripImage } from './trip-image.entity.js';
import { TripPickupPoint } from './trip-pickup-point.entity.js';
import { PackageBenefit } from './package-benefit.entity.js';

const STATUSES = Object.values(TripStatus)
  .map((value) => `'${value}'`)
  .join(', ');

// Aturan penting dijaga di DATABASE (bukan hanya di DTO), supaya data tetap benar
// walaupun suatu hari ada kode lain yang menulis ke tabel ini.
@Entity({ name: 'trips' })
@Index('IDX_trips_status_departure', ['status', 'departureDate'])
@Index('IDX_trips_destination', ['destinationId'])
@Index('IDX_trips_bureau', ['bureauId'])
@Check('CHK_trips_status', `"status" IN (${STATUSES})`)
@Check('CHK_trips_price_positive', '"price" > 0')
@Check('CHK_trips_capacity_positive', '"capacity" > 0')
@Check('CHK_trips_return_after_departure', '"return_date" >= "departure_date"')
@Check('CHK_trips_close_before_departure', '"registration_close_date" <= "departure_date"')
@Check('CHK_trips_open_before_close', '"registration_open_date" <= "registration_close_date"')
// Trip biasa: tanpa owner & penawaran. Trip Custom: WAJIB punya keduanya (Kamus Bab 10).
@Check(
  'CHK_trips_custom_consistency',
  `("is_custom" = false AND "owner_user_id" IS NULL AND "source_offer_id" IS NULL)
   OR ("is_custom" = true AND "owner_user_id" IS NOT NULL AND "source_offer_id" IS NOT NULL)`,
)
// Trip yang disembunyikan wajib punya waktu penyembunyian
@Check('CHK_trips_hidden_consistency', '"is_hidden" = false OR "hidden_at" IS NOT NULL')
export class Trip {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // bureaus (1) -> (N) trips
  @ManyToOne(() => Bureau, { nullable: false })
  @JoinColumn({ name: 'bureau_id' })
  bureau: Relation<Bureau>;

  @Column({ name: 'bureau_id', type: 'uuid' })
  bureauId: string;

  @ManyToOne(() => Destination, { nullable: false })
  @JoinColumn({ name: 'destination_id' })
  destination: Relation<Destination>;

  @Column({ name: 'destination_id', type: 'uuid' })
  destinationId: string;

  @ManyToOne(() => VehicleType, { nullable: false })
  @JoinColumn({ name: 'vehicle_type_id' })
  vehicleType: Relation<VehicleType>;

  @Column({ name: 'vehicle_type_id', type: 'uuid' })
  vehicleTypeId: string;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  // Harga per orang (Rupiah). NUMERIC(12,2) agar tidak ada pembulatan aneh.
  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: decimalTransformer })
  price: number;

  // Kuota maksimal peserta. Tidak boleh melebihi seat_count kendaraan (dicek aplikasi, BR-03).
  @Column({ type: 'smallint' })
  capacity: number;

  // Tipe 'date' dibaca sebagai teks "YYYY-MM-DD" (tanpa jam, tanpa zona waktu)
  @Column({ name: 'departure_date', type: 'date' })
  departureDate: string;

  @Column({ name: 'return_date', type: 'date' })
  returnDate: string;

  @Column({ name: 'departure_time', type: 'time', nullable: true })
  departureTime: string | null;

  @Column({ name: 'registration_open_date', type: 'date' })
  registrationOpenDate: string;

  @Column({ name: 'registration_close_date', type: 'date' })
  registrationCloseDate: string;

  @Column({ name: 'accommodation_name', type: 'varchar', length: 120, nullable: true })
  accommodationName: string | null;

  @Column({ name: 'accommodation_detail', type: 'text', nullable: true })
  accommodationDetail: string | null;

  @Column({ type: 'varchar', length: 12, default: TripStatus.DRAFT })
  status: TripStatus;

  // true = Trip Custom (privat) hasil Request Trip. Dibuat otomatis oleh modul Penawaran nanti.
  @Column({ name: 'is_custom', type: 'boolean', default: false })
  isCustom: boolean;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'owner_user_id' })
  owner: Relation<User> | null;

  @Column({ name: 'owner_user_id', type: 'uuid', nullable: true })
  ownerUserId: string | null;

  // FK ke trip_offers.id ditambahkan saat modul Penawaran dibuat (tabelnya belum ada).
  @Column({ name: 'source_offer_id', type: 'uuid', nullable: true, unique: true })
  sourceOfferId: string | null;

  // ---- Moderasi Admin (FR-D04). Kolom TAMBAHAN di luar Kamus Data v5. ----
  // Dibuat sebagai penanda terpisah (bukan status) agar trip yang disembunyikan lalu
  // dipulihkan kembali ke status semula (mis. PUBLISHED) tanpa kehilangan riwayat.
  @Column({ name: 'is_hidden', type: 'boolean', default: false })
  isHidden: boolean;

  @Column({ name: 'hidden_reason', type: 'text', nullable: true })
  hiddenReason: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'hidden_by' })
  hiddenByUser: Relation<User> | null;

  @Column({ name: 'hidden_by', type: 'uuid', nullable: true })
  hiddenBy: string | null;

  @Column({ name: 'hidden_at', type: 'timestamptz', nullable: true })
  hiddenAt: Date | null;

  // trips (1) -> (N) tabel anak
  @OneToMany(() => TripCategory, (tripCategory) => tripCategory.trip)
  tripCategories: Relation<TripCategory[]>;

  @OneToMany(() => TripImage, (image) => image.trip)
  images: Relation<TripImage[]>;

  @OneToMany(() => TripPickupPoint, (point) => point.trip)
  pickupPoints: Relation<TripPickupPoint[]>;

  @OneToMany(() => PackageBenefit, (benefit) => benefit.trip)
  benefits: Relation<PackageBenefit[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
