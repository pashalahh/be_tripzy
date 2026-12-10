import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn } from 'typeorm';

// Jenis akun yang boleh memegang sebuah role (sesuai users.role). Role Admin hanya untuk akun Admin, dst.
export const BASE_ROLES = ['WISATAWAN', 'BIRO', 'ADMIN'] as const;
export type BaseRole = (typeof BASE_ROLES)[number];

@Entity({ name: 'roles' })
@Unique('UQ_roles_name', ['name'])
@Check('CHK_roles_base_role', `"base_role" IN ('WISATAWAN', 'BIRO', 'ADMIN')`)
export class Role {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40 })
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  @Column({ name: 'base_role', type: 'varchar', length: 12 })
  baseRole: BaseRole;

  // Role bawaan (SUPERADMIN, ADMIN, BIRO, WISATAWAN) tidak bisa dihapus/diubah namanya
  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem: boolean;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
