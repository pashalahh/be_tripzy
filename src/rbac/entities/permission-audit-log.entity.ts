import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn } from 'typeorm';

// Jejak setiap perubahan role/permission/penugasan. Hanya ditambah, tidak pernah diubah atau dihapus.
@Entity({ name: 'permission_audit_logs' })
@Index('IDX_permission_audit_created', ['createdAt'])
@Index('IDX_permission_audit_target', ['targetType', 'targetId'])
export class PermissionAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Pelaku. NULL jika akunnya sudah dihapus (jejak tetap ada).
  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId: string | null;

  // ROLE_CREATED | ROLE_UPDATED | ROLE_DELETED | PERMISSIONS_REPLACED | ROLE_ASSIGNED | ROLE_REVOKED
  @Column({ type: 'varchar', length: 30 })
  action: string;

  @Column({ name: 'target_type', type: 'varchar', length: 20 })
  targetType: 'ROLE' | 'USER';

  @Column({ name: 'target_id', type: 'uuid', nullable: true })
  targetId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  detail: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
