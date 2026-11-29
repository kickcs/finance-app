import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('crypto_currencies')
export class CryptoCurrencyOrmEntity {
  @PrimaryColumn({ name: 'catalog_id', type: 'varchar', length: 100 })
  catalogId: string;

  @Column({ type: 'varchar', length: 50 })
  symbol: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ name: 'image_url', type: 'text', nullable: true })
  imageUrl: string | null;

  @Column({ name: 'is_stablecoin', type: 'boolean', default: false })
  isStablecoin: boolean;

  @Column({ name: 'usd_change_24h', type: 'decimal', precision: 18, scale: 8, nullable: true })
  usdChange24h: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
