import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Ежедневный снимок стоимости портфеля в USD: история задним числом не восстанавливается. */
export class AddPortfolioValueSnapshots1796000000000 implements MigrationInterface {
  name = 'AddPortfolioValueSnapshots1796000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "portfolio_value_snapshots" (
        "user_id" uuid NOT NULL,
        "date" date NOT NULL,
        "usd_value" numeric(24,8) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_portfolio_value_snapshots" PRIMARY KEY ("user_id", "date"),
        CONSTRAINT "FK_portfolio_value_snapshots_profiles" FOREIGN KEY ("user_id")
          REFERENCES "profiles"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "portfolio_value_snapshots"`);
  }
}
