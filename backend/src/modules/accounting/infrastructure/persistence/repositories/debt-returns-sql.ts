import { DEBT_CATEGORY_IDS } from '../../../domain/constants/default-categories';
import { assertSqlAlias } from './sql-alias';

interface ReturnsScope {
  /** Чьи платежи: по умолчанию платили мне, `RETURN_FROM_ME` — платил я. */
  category?: typeof DEBT_CATEGORY_IDS.RETURN_TO_ME | typeof DEBT_CATEGORY_IDS.RETURN_FROM_ME;
  /** SQL-выражение `uuid[]`: учесть только платежи на эти счета. */
  accountIds?: string;
}

/**
 * Платежи по Долгам, начатым операцией `alias`: не все связи Долга (их список — `debt-links`), а
 * только сами платежи, у старых долгов — закрытие. OR, а не COALESCE, чтобы работали индексы `debts`.
 */
function ownReturnedSql(alias: string, scope: ReturnsScope): string {
  return `COALESCE((
    SELECT SUM(nr.amount)
    FROM debts nd
    JOIN transactions nr
      ON (nr.debt_id IS NOT NULL AND nr.debt_id = nd.id)
      OR (nr.debt_id IS NULL AND nd.close_transaction_id = nr.id)
    WHERE (nd.source_transaction_id = ${alias}.id
        OR (nd.source_transaction_id IS NULL AND nd.transaction_id = ${alias}.id))
      AND nr.category_id = '${scope.category ?? DEBT_CATEGORY_IDS.RETURN_TO_ME}'
      AND nr.is_informational IS NOT TRUE
      ${scope.accountIds ? `AND nr.account_id = ANY(${scope.accountIds})` : ''}
  ), 0)`;
}

/**
 * Сколько вернули по операции `alias`. Часть Оплаты с двух счетов берёт свои платежи плюс
 * излишек второй части, но не больше своей суммы: сумма остатков двух частей = итог − платежи.
 */
export function returnedSql(alias: string, scope: ReturnsScope = {}): string {
  assertSqlAlias(alias, ['nd', 'nr', 'ns']);
  const own = ownReturnedSql(alias, scope);
  return `(CASE
    WHEN ${alias}.payment_group_id IS NULL THEN ${own}
    ELSE LEAST(${alias}.amount, ${own} + COALESCE((
      SELECT GREATEST(0, ${ownReturnedSql('ns', scope)} - ns.amount)
      FROM transactions ns
      WHERE ns.payment_group_id = ${alias}.payment_group_id AND ns.id <> ${alias}.id
      LIMIT 1
    ), 0))
  END)`;
}
