import { lockedByDebtSql } from '../../../../debt/application/linked-records';
import { assertSqlAlias } from './sql-alias';

/** Признаки самой строки; про Долг отвечает его module. */
function ownLockedSql(a: string): string {
  return `(
    COALESCE(${a}.is_informational, false)
    OR ${a}.type = 'adjustment'
    OR ${lockedByDebtSql(a)}
  )`;
}

/**
 * SQL-условие «строка вне массовой правки»: единый предикат для списка (`bulkLocked`), итога и
 * самой правки. Комиссия Долга сюда не входит: её правят и удаляют как обычную запись. Пара оплаты правится целиком, поэтому закрытая половина закрывает и вторую.
 */
export function lockedForBulkSql(alias: string): string {
  // `bl_s` занят подзапросом второй половины пары.
  assertSqlAlias(alias, ['bl_s']);
  return `(
    ${ownLockedSql(alias)}
    OR (${alias}.payment_group_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM transactions bl_s
      WHERE bl_s.payment_group_id = ${alias}.payment_group_id AND bl_s.id <> ${alias}.id
        AND ${ownLockedSql('bl_s')}
    ))
  )`;
}
