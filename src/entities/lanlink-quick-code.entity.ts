import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from './user.entity';

@Index('idx_lanlink_quick_codes_user', ['user_id'], { unique: true })
@Index('idx_lanlink_quick_codes_hash', ['code_hash'], { unique: true })
@Index('idx_lanlink_quick_codes_prefix', ['code_prefix'])
@Index('idx_lanlink_quick_codes_enabled', ['enabled'])
@Entity('lanlink_quick_codes')
export class LanLinkQuickCode {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  user_id: number;

  @Column({ length: 24 })
  code_prefix: string;

  @Column({ length: 64 })
  code_hash: string;

  @Column({ type: 'boolean', default: true })
  enabled: boolean;

  @Column({ type: 'int', default: 1 })
  token_version: number;

  @Column({ type: 'datetime', nullable: true })
  rotated_at: Date | null;

  @Column({ type: 'datetime', nullable: true })
  last_used_at: Date | null;

  /**
   * End of the short-lived validity window. A NULL value (rows written before
   * the lifetime migration) is treated as expired, never as "never expires".
   */
  @Column({ type: 'datetime', nullable: true })
  expires_at: Date | null;

  /**
   * Timestamp of the single successful validation that consumed this code.
   * Set together with `enabled = false` in the same conditional UPDATE, so a
   * code can be redeemed at most once even under concurrent requests.
   */
  @Column({ type: 'datetime', nullable: true })
  consumed_at: Date | null;

  @Column({ type: 'int', default: 0 })
  use_count: number;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @ManyToOne(() => User, { eager: false, nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;
}
