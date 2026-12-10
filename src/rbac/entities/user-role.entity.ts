import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn } from 'typeorm';

import { User } from '../../user/entities/user.entity.js';
import { Role } from './role.entity.js';

// Akun yang punya role eksplisit memakai HANYA izin dari role-role ini. Akun tanpa baris di sini
// memakai role bawaan sesuai users.role (WISATAWAN / BIRO / ADMIN).
@Entity({ name: 'user_roles' })
@Unique('UQ_user_roles_user_role', ['userId', 'roleId'])
@Index('IDX_user_roles_role', ['roleId'])
export class UserRole {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => Role, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'role_id' })
  role: Relation<Role>;

  @Column({ name: 'role_id', type: 'uuid' })
  roleId: string;

  @Column({ name: 'assigned_by', type: 'uuid', nullable: true })
  assignedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
