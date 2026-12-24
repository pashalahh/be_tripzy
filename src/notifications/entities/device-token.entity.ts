import {
  Check, 
  Column, 
  CreateDateColumn, 
  Entity, 
  Index, 
  JoinColumn, 
  ManyToOne,
  PrimaryGeneratedColumn, 
  type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { User } from '../../user/entities/user.entity.js';

// Token perangkat untuk push notification (FCM). Satu pengguna bisa punya beberapa perangkat.
@Entity({ name: 'device_tokens' })
@Unique('UQ_device_tokens_token', ['token'])
@Index('IDX_device_tokens_user', ['userId'])
@Check('CHK_device_tokens_platform', `"platform" IN ('ANDROID', 'IOS', 'WEB')`)
export class DeviceToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 512 })
  token: string;

  @Column({ type: 'varchar', length: 10 })
  platform: 'ANDROID' | 'IOS' | 'WEB';

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
