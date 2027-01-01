import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Расхождение с банком, которое пользователь скрыл: сумма разницы и когда скрыл. */
export class AddHiddenDivergence1796100000000 implements MigrationInterface {
  name = 'AddHiddenDivergence1796100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "card_account_mappings"
        ADD COLUMN "hidden_difference" numeric(24,8),
        ADD COLUMN "hidden_at" TIMESTAMP WITH TIME ZONE
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "card_account_mappings"
        DROP COLUMN "hidden_at",
        DROP COLUMN "hidden_difference"
    `);
  }
}
