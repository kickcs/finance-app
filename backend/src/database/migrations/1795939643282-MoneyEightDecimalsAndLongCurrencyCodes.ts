import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Колонки сумм: таблица, колонка, прежняя и новая точность. Целая часть не сужается. */
const AMOUNT_COLUMNS: ReadonlyArray<
  [table: string, column: string, before: string, after: string]
> = [
  ['account_balances', 'balance', '18,2', '24,8'],
  ['accounts', 'balance', '18,2', '24,8'],
  ['accounts', 'credit_limit', '18,2', '24,8'],
  ['accounts', 'total_amount', '18,2', '24,8'],
  ['accounts', 'monthly_payment', '18,2', '24,8'],
  ['transactions', 'amount', '18,2', '24,8'],
  ['transactions', 'to_amount', '18,2', '24,8'],
  ['quick_actions', 'amount', '12,2', '18,8'],
  ['debts', 'total_amount', '18,2', '24,8'],
  ['debts', 'remaining_amount', '18,2', '24,8'],
  ['debts', 'monthly_payment', '18,2', '24,8'],
  ['debts', 'forgiven_amount', '18,2', '24,8'],
  ['debts', 'fee_amount', '18,2', '24,8'],
  ['budgets', 'amount', '15,2', '21,8'],
  ['goals', 'target_amount', '18,2', '24,8'],
  ['goals', 'current_amount', '18,2', '24,8'],
  ['recurring_subscriptions', 'amount', '18,2', '24,8'],
  ['imported_transactions', 'amount', '18,2', '24,8'],
  ['imported_transactions', 'balance_after', '18,2', '24,8'],
];

/** Колонки валют, ограниченные тремя символами; ключ криптовалюты длиннее. */
const CURRENCY_COLUMNS: ReadonlyArray<[table: string, column: string]> = [
  ['budgets', 'currency'],
  ['exchange_rates', 'base_currency'],
  ['exchange_rates', 'target_currency'],
];

/**
 * Суммы хранятся с 8 знаками, коды валют длиннее трёх символов (ADR 0002, 0004).
 * Только ALTER COLUMN TYPE: генератор пересоздаёт колонку при смене длины и теряет данные.
 */
export class MoneyEightDecimalsAndLongCurrencyCodes1795939643282 implements MigrationInterface {
  name = 'MoneyEightDecimalsAndLongCurrencyCodes1795939643282';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, column, , after] of AMOUNT_COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE numeric(${after})`,
      );
    }
    for (const [table, column] of CURRENCY_COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE character varying`,
      );
    }
  }

  /** Откат режет знаки до копеек и падает, если в колонках валют уже есть длинные коды. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, column] of CURRENCY_COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE character varying(3)`,
      );
    }
    for (const [table, column, before] of AMOUNT_COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE numeric(${before})`,
      );
    }
  }
}
