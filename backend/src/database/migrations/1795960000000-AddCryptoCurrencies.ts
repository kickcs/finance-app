import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Справочник выбранных криптовалют (ADR 0004) и курс с 18 знаками: у дешёвых монет цена в USD
 * меньше 1e-8, и восьми знаков `numeric(18,8)` на неё не хватает.
 */
export class AddCryptoCurrencies1795960000000 implements MigrationInterface {
  name = 'AddCryptoCurrencies1795960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "crypto_currencies" (
        "catalog_id" character varying(100) NOT NULL,
        "symbol" character varying(50) NOT NULL,
        "name" character varying(200) NOT NULL,
        "image_url" text,
        "is_stablecoin" boolean NOT NULL DEFAULT false,
        "usd_change_24h" numeric(18,8),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_crypto_currencies" PRIMARY KEY ("catalog_id")
      )
    `);
    await queryRunner.query(`ALTER TABLE "exchange_rates" ALTER COLUMN "rate" TYPE numeric(36,18)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "exchange_rates" ALTER COLUMN "rate" TYPE numeric(18,8)`);
    await queryRunner.query(`DROP TABLE IF EXISTS "crypto_currencies"`);
  }
}
