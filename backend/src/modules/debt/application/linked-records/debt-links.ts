import type { Debt } from '../../domain/aggregates/debt';

/**
 * Связи Долга с записями истории: колонка `debts` и поле агрегата. Новую связь добавлять сюда,
 * а что можно с её записью, решает `LinkedDebts`.
 */
const LINKS = {
  issue: { column: 'transaction_id', recordId: (debt: Debt) => debt.transactionId },
  split: { column: 'source_transaction_id', recordId: (debt: Debt) => debt.sourceTransactionId },
  close: { column: 'close_transaction_id', recordId: (debt: Debt) => debt.closeTransactionId },
  fee: { column: 'fee_transaction_id', recordId: (debt: Debt) => debt.feeTransactionId },
} as const;

type DebtLink = keyof typeof LINKS;

/** Записи, на которые ссылается Долг; `withExpense: false` — без расхода, общего с другими долями. */
export function recordIdsOf(debt: Debt, { withExpense = true } = {}): string[] {
  const { split, ...own } = LINKS;
  const links = withExpense ? [...Object.values(own), split] : Object.values(own);
  return links.map((link) => link.recordId(debt)).filter((id) => id !== null);
}

const linkedSql = (link: DebtLink, alias: string): string =>
  `EXISTS (SELECT 1 FROM debts bl_d WHERE bl_d.${LINKS[link].column} = ${alias}.id)`;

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
    OR d.${LINKS.issue.column} = $1
    OR d.${LINKS.split.column} = ANY($2::uuid[])`;

/** Долги пользователя `$1`, у комиссии которых есть своя запись. */
export const DEBTS_WITH_FEE_SQL = `
  SELECT id FROM debts WHERE user_id = $1 AND ${LINKS.fee.column} IS NOT NULL`;

/** Долги пользователя за записями `$2`: по любой из ссылок и по `debt_id` самих записей. */
export const DEBTS_OF_RECORDS_SQL = `
  SELECT d.id FROM debts d
  WHERE d.user_id = $1 AND (
    ${Object.values(LINKS)
      .map(({ column }) => `d.${column} = ANY($2::uuid[])`)
      .join('\n    OR ')}
    OR d.id IN (SELECT debt_id FROM transactions WHERE id = ANY($2::uuid[]) AND debt_id IS NOT NULL)
  )
  ORDER BY d.id`;
