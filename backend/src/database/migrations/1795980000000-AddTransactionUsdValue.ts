import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Снимок стоимости операции в USD на момент записи (ADR 0003). Есть только у операций со
 * стороной в криптовалюте; у старых и фиатных — NULL.
 */
export class AddTransactionUsdValue1795980000000 implements MigrationInterface {
  name = 'AddTransactionUsdValue1795980000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "usd_value" numeric(24,8)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN IF EXISTS "usd_value"`);
  }
}
