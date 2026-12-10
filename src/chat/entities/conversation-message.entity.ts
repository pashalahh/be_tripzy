import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity.js';
import { Conversation } from './conversation.entity.js';
import { MessageKind } from '../enums/message-kind.enum.js';

const KINDS = Object.values(MessageKind).map((v) => `'${v}'`).join(', ');

// Isi pesan chat (Kamus Data tabel 26). Pesan tidak bisa diubah/dihapus (jejak audit):
// karena itu tidak ada updated_at dan deleted_at.
@Entity({ name: 'conversation_messages' })
@Index('IDX_conv_messages_conversation_created', ['conversationId', 'createdAt'])
@Check('CHK_conv_messages_kind', `"kind" IN (${KINDS})`)
@Check('CHK_conv_messages_body', 'char_length("body") BETWEEN 1 AND 1000')
export class ConversationMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Conversation, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversation_id' })
  conversation: Relation<Conversation>;

  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId: string;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'sender_id' })
  sender: Relation<User>;

  @Column({ name: 'sender_id', type: 'uuid' })
  senderId: string;

  @Column({ type: 'varchar', length: 20, default: MessageKind.TEXT })
  kind: MessageKind;

  @Column({ type: 'text' })
  body: string;

  @Column({ name: 'trip_id', type: 'uuid', nullable: true })
  tripId: string | null;

  @Column({ name: 'booking_id', type: 'uuid', nullable: true })
  bookingId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
