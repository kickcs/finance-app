import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Debt } from '../../domain/aggregates/debt';
import { runInTransaction } from '../../../../shared/infrastructure/run-in-transaction';
import { loadOwnedDebt, lockDebts } from '../debt-lock';
import { recordIdsOf } from '../linked-records';
import { expensePartsOf, lockRecordsWithAccounts } from '../record-locks';
import type { SettlementDeps } from './settlement-deps';
import { deleteRecords, reverseSettlement } from './settlement-reversal';

/** Расчёты, которых коснулся долг: общий фрагмент запросов, параметр `$1` — id долга. */
const DEBT_SETTLEMENT_IDS =
  'SELECT settlement_id FROM transactions WHERE debt_id = $1 AND settlement_id IS NOT NULL';

interface SettlementRow {
  settlement_id: string;
  shared: boolean;
}

/** Расчёты долга от нового к старому; `shared` — в расчёте есть записи других долгов. */
async function settlementsOf(manager: EntityManager, debtId: string): Promise<SettlementRow[]> {
  return manager.query<SettlementRow[]>(
    `SELECT settlement_id, BOOL_OR(debt_id IS NOT NULL AND debt_id <> $1) AS shared
     FROM transactions
     WHERE settlement_id IN (${DEBT_SETTLEMENT_IDS})
     GROUP BY settlement_id
     ORDER BY MAX(created_at) DESC, settlement_id DESC`,
    [debtId],
  );
}

/** Долг и все долги его расчётов — их отмена возьмёт те же замки, поэтому удаление запирает их заранее. */
async function debtIdsWithSettlementPeers(
  manager: EntityManager,
  debtId: string,
): Promise<string[]> {
  const rows = await manager.query<{ debt_id: string }[]>(
    `SELECT DISTINCT debt_id FROM transactions
     WHERE debt_id IS NOT NULL AND settlement_id IN (${DEBT_SETTLEMENT_IDS})`,
    [debtId],
  );
  return [debtId, ...rows.map((row) => row.debt_id)];
}

/**
 * Пока ждали замок, долг мог войти в общий расчёт. Запирать нового соседа поздно: замок не по
 * порядку id замкнул бы круг ожидания.
 */
async function assertSamePeers(
  manager: EntityManager,
  debtId: string,
  locked: readonly string[],
): Promise<void> {
  const current = await debtIdsWithSettlementPeers(manager, debtId);
  if (current.some((id) => !locked.includes(id))) {
    throw new ConflictException('По долгу только что прошёл расчёт, повторите действие');
  }
}

async function recordsOfSettlements(
  manager: EntityManager,
  settlementIds: string[],
): Promise<string[]> {
  if (settlementIds.length === 0) return [];
  const rows = await manager.query<{ id: string }[]>(
    `SELECT id FROM transactions WHERE settlement_id = ANY($1::uuid[])
     ORDER BY created_at ASC, id ASC`,
    [settlementIds],
  );
  return rows.map((row) => row.id);
}

/** Расход общий для долгов участников, на какой бы части оплаты они ни были: уходит с последним. */
async function isLastParticipant(manager: EntityManager, debt: Debt): Promise<boolean> {
  const parts = await expensePartsOf(manager, debt.sourceTransactionId);
  if (parts.length === 0) return false;
  const [{ exists }] = await manager.query<{ exists: boolean }[]>(
    `SELECT EXISTS(
       SELECT 1 FROM debts WHERE source_transaction_id = ANY($1::uuid[]) AND id <> $2
     ) AS exists`,
    [parts.map((part) => part.id), debt.id],
  );
  return !exists;
}

/**
 * Запирает все записи, которые уйдут с долгом, и их счета. Правка операции берёт замки в том же
 * порядке, иначе удаление и правка ждали бы друг друга по кругу.
 */
async function lockRecords(manager: EntityManager, debt: Debt): Promise<void> {
  const rows = await manager.query<{ id: string }[]>(
    `SELECT id FROM transactions
     WHERE debt_id = $1 OR id = ANY($2::uuid[]) OR settlement_id IN (${DEBT_SETTLEMENT_IDS})
       OR payment_group_id IN (SELECT payment_group_id FROM transactions WHERE id = $3)`,
    [debt.id, recordIdsOf(debt), debt.sourceTransactionId],
  );
  await lockRecordsWithAccounts(
    manager,
    rows.map((row) => row.id),
  );
}

/** Всё, что осталось от долга после расчётов: свои записи, выдача, закрытие, чек, комиссия. */
async function remainingRecords(
  manager: EntityManager,
  debt: Debt,
  keepSource: boolean,
): Promise<string[]> {
  const withExpense = !keepSource && (await isLastParticipant(manager, debt));

  // Один запрос заодно убирает дубли и уже удалённые записи.
  const rows = await manager.query<{ id: string }[]>(
    `SELECT id FROM transactions WHERE debt_id = $1 OR id = ANY($2::uuid[])
     ORDER BY created_at ASC, id ASC`,
    [debt.id, recordIdsOf(debt, { withExpense })],
  );
  return rows.map((row) => row.id);
}

export interface RemoveDebtOptions {
  /** Внешняя транзакция БД. */
  manager?: EntityManager;
  /** Расход, из которого выделена доля, остаётся, даже если участник был последним. */
  keepSource?: boolean;
}

/**
 * Удаляет долг со всеми записями одной транзакцией БД. Расчёты, затронувшие и
 * другие долги, отменяются штатно — с проверкой порядка по этим долгам.
 */
export async function removeDebtWithRecords(
  deps: SettlementDeps,
  userId: string,
  debtId: string,
  { manager: outerManager, keepSource = false }: RemoveDebtOptions = {},
): Promise<void> {
  await runInTransaction(deps.dataSource, outerManager, async (manager) => {
    const peers = await debtIdsWithSettlementPeers(manager, debtId);
    const known = await lockDebts(deps.debtRepository, manager, userId, peers);
    const debt = await loadOwnedDebt(deps.debtRepository, userId, debtId, { manager, known });
    await assertSamePeers(manager, debtId, peers);

    const deleteAll = (ids: string[]) => deleteRecords(deps, userId, ids, manager);

    await lockRecords(manager, debt);
    const settlements = await settlementsOf(manager, debtId);
    // Свои расчёты (платёж, переплата) уходят первыми: они новее зачёта и блокировали
    // бы его отмену, хотя долг всё равно исчезает.
    await deleteAll(
      await recordsOfSettlements(
        manager,
        settlements.filter((s) => !s.shared).map((s) => s.settlement_id),
      ),
    );
    // Общие расчёты — от нового к старому: иначе более поздний заблокирует более ранний.
    for (const { settlement_id } of settlements.filter((s) => s.shared)) {
      await reverseSettlement(deps, userId, settlement_id, manager);
    }

    await deleteAll(await remainingRecords(manager, debt, keepSource));
    await deps.debtRepository.delete(debtId, manager);
  });
}
