/** Колонки `debts`, которыми Долг ссылается на запись истории. Новая связь добавляется только сюда. */
const LINK_COLUMNS = {
  issue: 'transaction_id',
  split: 'source_transaction_id',
  close: 'close_transaction_id',
  fee: 'fee_transaction_id',
} as const;

type DebtLink = keyof typeof LINK_COLUMNS;

const linkedSql = (link: DebtLink, alias: string): string =>
  `EXISTS (SELECT 1 FROM debts bl_d WHERE bl_d.${LINK_COLUMNS[link]} = ${alias}.id)`;

/** Комиссия Долга: правится и удаляется как обычная запись, но Долг меняется вместе с ней. */
export function debtFeeSql(alias: string): string {
  return linkedSql('fee', alias);
}

/**
 * Запись, которую массовая правка не трогает из-за Долга. Отдельные EXISTS, а не один с OR, —
 * так каждый идёт по своему индексу `debts`.
 */
export function lockedByDebtSql(alias: string): string {
  const links: DebtLink[] = ['issue', 'split', 'close'];
  return `(
    ${alias}.debt_id IS NOT NULL
    OR ${alias}.settlement_id IS NOT NULL
    OR ${links.map((link) => linkedSql(link, alias)).join('\n    OR ')}
  )`;
}

/** Долги, которыми занят id клиента `$1`: сам Долг, выдача и доли его операции с частями `$2`. */
export const DEBTS_UNDER_KEY_SQL = `
  SELECT d.id FROM debts d
  WHERE d.id = $1
    OR d.${LINK_COLUMNS.issue} = $1
    OR d.${LINK_COLUMNS.split} = ANY($2::uuid[])`;

/** Долги пользователя за записями `$2`: по любой из ссылок и по `debt_id` самих записей. */
export const DEBTS_OF_RECORDS_SQL = `
  SELECT d.id FROM debts d
  WHERE d.user_id = $1 AND (
    ${Object.values(LINK_COLUMNS)
      .map((column) => `d.${column} = ANY($2::uuid[])`)
      .join('\n    OR ')}
    OR d.id IN (SELECT debt_id FROM transactions WHERE id = ANY($2::uuid[]) AND debt_id IS NOT NULL)
  )
  ORDER BY d.id`;
