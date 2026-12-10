import {
  AfterInsert,
  AfterLoad,
  AfterUpdate,
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer.js';

// Batas koordinat dijaga database (bukan hanya DTO), sesuai Kamus Data v5 Bab 7
@Check('CHK_destinations_latitude', '"latitude" BETWEEN -90 AND 90')
@Check('CHK_destinations_longitude', '"longitude" BETWEEN -180 AND 180')
@Entity({ name: 'destinations' })
export class Destination {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  name: string;

  @Column({ type: 'varchar', length: 80 })
  province: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  city: string | null;

  // Koordinat untuk API cuaca Open-Meteo
  @Column({ type: 'numeric', precision: 9, scale: 6, transformer: decimalTransformer })
  latitude: number;

  @Column({ type: 'numeric', precision: 9, scale: 6, transformer: decimalTransformer })
  longitude: number;

  @Column({ type: 'int', nullable: true })
  elevation: number | null;

  @Column({ name: 'weather_station_city', type: 'varchar', length: 80, nullable: true })
  weatherStationCity: string | null;

  @Column({ name: 'is_lens_supported', type: 'boolean', default: false })
  isLensSupported: boolean;

  @Column({ name: 'lens_class_name', type: 'varchar', length: 80, nullable: true, unique: true })
  lensClassName: string | null;

  // Bukan kolom database. Teks untuk dropdown: "Gunung Bromo (Jawa Timur)"
  label: string;

  @AfterLoad()
  @AfterInsert()
  @AfterUpdate()
  setLabel() {
    this.label = `${this.name} (${this.province})`;
  }

  // Relasi ke trips akan ditambahkan saat modul Trip dibuat

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
