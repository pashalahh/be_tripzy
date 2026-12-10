import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity.js';
import { ChatSender } from '../enums/chat-sender.enum.js';
import { decimalTransformer } from '../../common/transformers/decimal.transformer.js';

// Riwayat percakapan Wisatawan dengan Chatbot AI (Kamus Data tabel 24). Berbeda dengan chat Wisatawan-Biro.
@Entity({ name: 'chatbot_messages' })
@Index('IDX_chatbot_messages_session_created', ['sessionId', 'createdAt'])
@Check('CHK_chatbot_messages_sender', `"sender" IN ('USER', 'BOT')`)
@Check('CHK_chatbot_messages_confidence', '"confidence" IS NULL OR "confidence" BETWEEN 0 AND 1')
export class ChatbotMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User> | null;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @Column({ type: 'varchar', length: 5 })
  sender: ChatSender;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  intent: string | null;

  @Column({ type: 'numeric', precision: 4, scale: 3, nullable: true, transformer: decimalTransformer })
  confidence: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
