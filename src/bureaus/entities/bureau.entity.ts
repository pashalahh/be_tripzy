import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity.js';
import { VerificationStatus } from '../enums/verification-status.enum.js';
import type { AiBureauReviewResult } from '../../ai/ai-client.service.js';

@Entity({ name: 'bureaus' })
@Index('IDX_bureaus_verification_status', ['verificationStatus'])
@Check(
  'CHK_bureaus_verification_status',
  `"verification_status" IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED')`,
)
export class Bureau {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // users (1) <-> (1) bureaus
  @OneToOne(() => User, (user) => user.bureau, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'company_name', type: 'varchar', length: 150 })
  companyName: string;

  // Satu-satunya nomor Biro (Kamus v5). Dipakai Admin untuk menghubungi saat verifikasi.
  @Column({ name: 'company_phone', type: 'varchar', length: 20 })
  companyPhone: string;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  city: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'logo_path', type: 'varchar', length: 255, nullable: true })
  logoPath: string | null;

  @Column({
    name: 'verification_status',
    type: 'varchar',
    length: 12,
    default: VerificationStatus.UNVERIFIED,
  })
  verificationStatus: VerificationStatus;

  @Column({ name: 'verification_note', type: 'text', nullable: true })
  verificationNote: string | null;

  // users (1) -> (N) bureaus : Admin yang memverifikasi
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'verified_by' })
  verifier: Relation<User> | null;

  @Column({ name: 'verified_by', type: 'uuid', nullable: true })
  verifiedBy: string | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  // Hasil pemeriksaan otomatis Agentic AI (PROCESSING | LAYAK | PERLU_CEK_MANUAL | FAILED)
  @Column({ name: 'ai_review_status', type: 'varchar', length: 20, nullable: true })
  aiReviewStatus: 'PROCESSING' | 'LAYAK' | 'PERLU_CEK_MANUAL' | 'FAILED' | null;

  @Column({ name: 'ai_review_result', type: 'jsonb', nullable: true })
  aiReviewResult: AiBureauReviewResult | null;

  @Column({ name: 'ai_reviewed_at', type: 'timestamptz', nullable: true })
  aiReviewedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
