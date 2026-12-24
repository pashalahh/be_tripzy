import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'vehicle_types' })
@Check('CHK_vehicle_types_seat_count_positive', '"seat_count" > 0')
export class VehicleType {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // contoh: 'Bus Besar + Legrest (Dudukan Kaki)', 'Hiace Commuter'
  @Column({ type: 'varchar', length: 80, unique: true })
  name: string;

  // '2-2' / '2-3' / '1-2'
  @Column({ name: 'seat_layout', type: 'varchar', length: 15, nullable: true })
  seatLayout: string | null;

  @Column({ name: 'seat_count', type: 'smallint' })
  seatCount: number;

  // Relasi ke trips akan ditambahkan saat modul Trip dibuat

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
