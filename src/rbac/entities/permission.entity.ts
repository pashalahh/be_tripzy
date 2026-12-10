import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn } from 'typeorm';

// Satu izin. code = nama ringkas untuk guard ("rating.moderate"); action + subject = istilah CASL
// ("moderate" pada "Rating"); conditions = syarat kepemilikan (ABAC), mis. {"bureauId": "${bureau.id}"}.
@Entity({ name: 'permissions' })
@Unique('UQ_permissions_code', ['code'])
@Index('IDX_permissions_subject', ['subject'])
export class Permission {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  code: string;

  @Column({ type: 'varchar', length: 30 })
  action: string;

  @Column({ type: 'varchar', length: 40 })
  subject: string;

  @Column({ type: 'jsonb', nullable: true })
  conditions: Record<string, unknown> | null;

  // true = LARANGAN (CASL "cannot"), mengalahkan izin yang sama
  @Column({ type: 'boolean', default: false })
  inverted: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
