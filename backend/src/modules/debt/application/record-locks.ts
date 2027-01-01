import type { EntityManager } from 'typeorm';
import { lockAccounts } from '../../accounting/application/helpers/account-rows';

/** Что Долгу нужно знать о записи истории. */
export interface LedgerRecord {
  id: string;
  userId: string;
  accountId: string;
  categoryId: string;
  type: string;
  amount: number;
  currency: string;
  date: Date;
  debtId: string | null;
  settlementId: string | null;
  paymentGroupId: string | null;
  isInformational: boolean;
}

const RECORD_SQL = `
  SELECT id, user_id AS "userId", account_id AS "accountId", category_id AS "categoryId", type,
         amount::float8 AS amount, currency, date, debt_id AS "debtId",
         settlement_id AS "settlementId", payment_group_id AS "paymentGroupId",
         is_informational AS "isInformational"
  FROM transactions`;

export async function findRecord(
  manager: EntityManager,
  id: string,
): Promise<LedgerRecord | undefined> {
  const rows = await manager.query<LedgerRecord[]>(`${RECORD_SQL} WHERE id = $1`, [id]);
  return rows[0];
}

/** Запись и вторая часть её оплаты. */
export function findRecordParts(
  manager: EntityManager,
  { id, paymentGroupId }: Pick<LedgerRecord, 'id' | 'paymentGroupId'>,
): Promise<LedgerRecord[]> {
  return manager.query<LedgerRecord[]>(`${RECORD_SQL} WHERE id = $1 OR payment_group_id = $2`, [
    id,
    paymentGroupId,
  ]);
}

/** Записи Расчёта в порядке создания. */
export function findSettlementRecords(
  manager: EntityManager,
  settlementId: string,
): Promise<LedgerRecord[]> {
  return manager.query<LedgerRecord[]>(
    `${RECORD_SQL} WHERE settlement_id = $1 ORDER BY created_at, id`,
    [settlementId],
  );
}

/** Части расхода, из которого выделен Долг: участники бывают на любой из них. */
export async function expensePartsOf(
  manager: EntityManager,
  sourceTransactionId: string | null,
): Promise<LedgerRecord[]> {
  const expense = sourceTransactionId && (await findRecord(manager, sourceTransactionId));
  return expense ? findRecordParts(manager, expense) : [];
}

/**
 * Запирает записи, потом их счета и `accountIds` — каждое по id и до первого изменения. Взятые по
 * ходу правок, те же замки шли бы в разном порядке, и две операции ждали бы друг друга по кругу.
 */
export async function lockRecordsWithAccounts(
  manager: EntityManager,
  recordIds: readonly (string | null)[],
  accountIds: readonly (string | null | undefined)[] = [],
): Promise<LedgerRecord[]> {
  const records = await manager.query<LedgerRecord[]>(
    `${RECORD_SQL} WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
    [recordIds.filter((id) => id !== null)],
  );
  const touched = [...records.map((record) => record.accountId), ...accountIds];
  const ids = touched.filter((id): id is string => !!id);
  await lockAccounts(manager, ids);
  return records;
}
