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
import { User } from '../../user/entities/user.entity.js';
import { NotificationRefType, NotificationType } from '../enums/notification-type.enum.js';

const TYPES = Object.values(NotificationType).map((v) => `'${v}'`).join(', ');
const REF_TYPES = Object.values(NotificationRefType).map((v) => `'${v}'`).join(', ');

@Entity({ name: 'notifications' })
@Index('IDX_notifications_user_read_created', ['userId', 'isRead', 'createdAt'])
@Check('CHK_notifications_type', `"type" IN (${TYPES})`)
@Check('CHK_notifications_ref_type', `"ref_type" IS NULL OR "ref_type" IN (${REF_TYPES})`)
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 30 })
  type: NotificationType;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'text', nullable: true })
  body: string | null;

  @Column({ name: 'ref_type', type: 'varchar', length: 30, nullable: true })
  refType: NotificationRefType | null;

  @Column({ name: 'ref_id', type: 'uuid', nullable: true })
  refId: string | null;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
