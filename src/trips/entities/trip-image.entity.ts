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
import { TripImageType } from '../enums/trip-image-type.enum.js';
import { Trip } from './trip.entity.js';

const IMAGE_TYPES = Object.values(TripImageType)
  .map((value) => `'${value}'`)
  .join(', ');

// Semua foto trip dalam satu tabel. Database hanya menyimpan LOKASI file (image_path),
// bukan isi gambarnya (Kamus Data v5, aturan umum).
@Entity({ name: 'trip_images' })
@Index('IDX_trip_images_trip', ['tripId'])
// Hanya SATU foto sampul (is_primary = true) per trip. Dijaga database lewat unique index parsial.
@Index('UQ_trip_images_one_primary', ['tripId'], { unique: true, where: '"is_primary" = true' })
@Check('CHK_trip_images_type', `"image_type" IN (${IMAGE_TYPES})`)
@Check('CHK_trip_images_primary_gallery', `"is_primary" = false OR "image_type" = 'GALLERY'`)
export class TripImage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Trip, (trip) => trip.images, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Relation<Trip>;

  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @Column({ name: 'image_type', type: 'varchar', length: 20 })
  imageType: TripImageType;

  @Column({ name: 'image_path', type: 'varchar', length: 255 })
  imagePath: string;

  @Column({ name: 'is_primary', type: 'boolean', default: false })
  isPrimary: boolean;

  @Column({ name: 'sort_order', type: 'smallint', default: 0 })
  sortOrder: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
