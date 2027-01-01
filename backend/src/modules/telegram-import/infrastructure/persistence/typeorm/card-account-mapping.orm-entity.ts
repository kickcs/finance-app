import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('card_account_mappings')
@Index(['userId', 'cardMask'], { unique: true })
export class CardAccountMappingOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'card_mask', type: 'varchar' })
  cardMask: string;

  @Column({ name: 'account_id', type: 'uuid' })
  accountId: string;

  /** Расхождение, которое пользователь скрыл. */
  @Column({ name: 'hidden_difference', type: 'decimal', precision: 24, scale: 8, nullable: true })
  hiddenDifference: string | null;

  @Column({ name: 'hidden_at', type: 'timestamptz', nullable: true })
  hiddenAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
