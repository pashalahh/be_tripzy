import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { Notification } from './notification.entity.js';
import { DeliveryChannel, DeliveryStatus } from '../enums/delivery.enums.js';

// "Kotak keluar" (outbox): satu baris per notifikasi per kanal (email/push). Ditulis dalam transaksi
// yang sama dengan notifikasinya, lalu dikirim terpisah oleh penjadwal SETELAH transaksi selesai.
// Jadi email/push tidak pernah terkirim untuk kejadian yang akhirnya di-rollback.
@Entity({ name: 'notification_deliveries' })
@Unique('UQ_notification_deliveries_channel', ['notificationId', 'channel'])
@Index('IDX_notification_deliveries_due', ['status', 'nextAttemptAt'])
@Check('CHK_notification_deliveries_channel', `"channel" IN ('EMAIL', 'PUSH')`)
@Check('CHK_notification_deliveries_status', `"status" IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED')`)
export class NotificationDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Notification, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'notification_id' })
  notification: Relation<Notification>;

  @Column({ name: 'notification_id', type: 'uuid' })
  notificationId: string;

  @Column({ type: 'varchar', length: 10 })
  channel: DeliveryChannel;

  @Column({ type: 'varchar', length: 10, default: DeliveryStatus.PENDING })
  status: DeliveryStatus;

  @Column({ type: 'smallint', default: 0 })
  attempts: number;

  @Column({ name: 'last_error', type: 'varchar', length: 255, nullable: true })
  lastError: string | null;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', default: () => 'now()' })
  nextAttemptAt: Date;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
