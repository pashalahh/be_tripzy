import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { UserRole } from '../enums/user-role.enum.js';
import { Bureau } from '../../bureaus/entities/bureau.entity.js';

@Entity({ name: 'users' })
@Check('CHK_users_role', `"role" IN ('WISATAWAN', 'BIRO', 'ADMIN')`)
@Index('UQ_users_email_active', ['email'], { unique: true, where: '"deleted_at" IS NULL' })
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 150})
  email: string;

  @Column({ type: 'varchar', length: 20 })
  phone: string;

  // select:false -> kolom ini TIDAK ikut terbaca saat find() biasa (lebih aman)
  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash: string;

  @Column({ type: 'varchar', length: 15 })
  role: UserRole;

  // Lokasi user (diisi saat melengkapi profil). Dipakai agar saat Request Trip
  // Biro tahu asal keberangkatan wisatawan dan bisa memperkirakan harga.
  @Column({ type: 'varchar', length: 80, nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  province: string | null;

  @Column({ name: 'avatar_path', type: 'varchar', length: 255, nullable: true })
  avatarPath: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  // users (1) -> (1) bureaus (hanya terisi jika role = BIRO)
  @OneToOne(() => Bureau, (bureau) => bureau.user)
  bureau: Relation<Bureau> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
