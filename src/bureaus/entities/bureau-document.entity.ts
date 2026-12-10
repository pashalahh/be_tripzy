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
import { Bureau } from './bureau.entity.js';
import { DocumentType } from '../enums/document-type.enum.js';

@Entity({ name: 'bureau_documents' })
@Index('IDX_bureau_documents_bureau_id', ['bureauId'])
@Check(
  'CHK_bureau_documents_doc_type',
  `"doc_type" IN ('NIB', 'NPWP', 'KTP_PJ', 'SIUP', 'LAINNYA')`,
)
export class BureauDocument {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // bureaus (1) -> (N) bureau_documents
  @ManyToOne(() => Bureau, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bureau_id' })
  bureau: Relation<Bureau>;

  @Column({ name: 'bureau_id', type: 'uuid' })
  bureauId: string;

  @Column({ name: 'doc_type', type: 'varchar', length: 10 })
  docType: DocumentType;

  // Lokasi file DI SERVER (folder privat). Tidak pernah dikirim ke client.
  @Column({ name: 'file_path', type: 'varchar', length: 255 })
  filePath: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
