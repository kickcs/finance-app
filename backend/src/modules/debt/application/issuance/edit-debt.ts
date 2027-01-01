import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Debt } from '../../domain/aggregates/debt';
import { UpdateTransactionCommand } from '../../../accounting/application/commands/update-transaction/update-transaction.command';
import { changeAmount, changeDirection } from '../change-debt';
import type { UpdateDebtCommand } from '../commands/update-debt/update-debt.command';
import { assertSharesFit } from '../linked-records';
import {
  findRecord,
  findRecordParts,
  lockRecordsWithAccounts,
  type LedgerRecord,
} from '../record-locks';
import { loadOwnedDebt, lockDebts } from '../debt-lock';
import { changeFee } from './debt-fee';
import { assertOwnAccount, assertOwnRecords } from './issue-debt';
import { issueRecordOf } from './issue-record';
import type { IssuanceDeps } from './issuance-deps';
import { sharesOf } from './split-expense';

/** Правка Долга вместе с его операцией и комиссией: одна транзакция под замком долга. */
export function editDebt(deps: IssuanceDeps, command: UpdateDebtCommand): Promise<Debt> {
  const { id, userId, data, withinExpense } = command;
  const { debtRepository, commandBus } = deps;

  return deps.dataSource.transaction(async (manager) => {
    const known = await lockDebts(debtRepository, manager, userId, [id]);
    const debt = await loadOwnedDebt(debtRepository, userId, id, { manager, known });
    await assertNewLinks(manager, debt, data);
    if (data.accountId && data.accountId !== debt.accountId) {
      await assertOwnAccount(manager, userId, data.accountId);
    }

    const source = withinExpense ? await expensePartsOf(manager, debt) : [];
    const records = await lockRecordsWithAccounts(
      manager,
      [debt.transactionId, debt.feeTransactionId, ...source.map((part) => part.id)],
      [debt.accountId, data.accountId],
    );
    // Ссылка бывает висячей: запись удалили до того, как Долг стал следить за ней.
    const issue = records.find((record) => record.id === debt.transactionId);
    const fee = records.find((record) => record.id === debt.feeTransactionId);
    if (issue && (data.accountId === null || data.totalAmount === 0)) {
      throw new BadRequestException('У долга с операцией должны быть счёт и сумма больше нуля');
    }

    const before = snapshotOf(debt);
    applyChanges(debt, data);
    const changes = changesSince(before, debt);
    const expense = records.find((record) => record.id === source[0]?.id);
    if (expense) await assertShareFits(deps, expense, debt, manager);

    if (issue && Object.keys(changes).length > 0) {
      await commandBus.execute(
        new UpdateTransactionCommand(issue.id, userId, changes, true, manager),
      );
    }
    // Комиссию, которую держат на другом счёте, переезд долга не трогает.
    const sameAccount = fee?.accountId === (issue?.accountId ?? before.accountId);
    await changeFee(
      commandBus,
      debt,
      data.feeAmount ?? debt.feeAmount,
      {
        hasRecord: !!fee,
        moved: {
          ...(changes.date ? { date: changes.date } : {}),
          ...(changes.accountId && sameAccount ? { accountId: changes.accountId } : {}),
        },
      },
      manager,
    );
    return debtRepository.save(debt, manager);
  });
}

/** Расход, из которого выделена доля, со второй частью оплаты. */
async function expensePartsOf(manager: EntityManager, debt: Debt): Promise<LedgerRecord[]> {
  const { sourceTransactionId } = debt;
  const expense = sourceTransactionId && (await findRecord(manager, sourceTransactionId));
  return expense ? findRecordParts(manager, expense) : [];
}

/** Остальные доли читаются без замка: взятый после операций, он нарушил бы порядок замков. */
async function assertShareFits(
  { linkedRecords }: IssuanceDeps,
  expense: LedgerRecord,
  debt: Debt,
  manager: EntityManager,
): Promise<void> {
  const before = await linkedRecords.debtsUnder(expense.id, expense, debt.userId, manager);
  const after = before.map((share) => (share.id === debt.id ? debt : share));
  assertSharesFit(
    await sharesOf(manager, expense, after),
    expense.currency,
    await sharesOf(manager, expense, before),
  );
}

/** То, что Долг делит со своей операцией. */
function snapshotOf(debt: Debt) {
  const { type, categoryId } = issueRecordOf(debt);
  return {
    amount: debt.totalAmountValue,
    accountId: debt.accountId,
    date: debt.createdAt,
    type,
    categoryId,
  };
}

function changesSince(
  before: ReturnType<typeof snapshotOf>,
  debt: Debt,
): UpdateTransactionCommand['data'] {
  const after = snapshotOf(debt);
  return {
    ...(after.amount !== before.amount ? { amount: after.amount } : {}),
    ...(after.accountId && after.accountId !== before.accountId
      ? { accountId: after.accountId }
      : {}),
    ...(after.date.getTime() !== before.date.getTime() ? { date: after.date } : {}),
    ...(after.type !== before.type ? { type: after.type, categoryId: after.categoryId } : {}),
  };
}

function applyChanges(debt: Debt, data: UpdateDebtCommand['data']): void {
  const { totalAmount, feeAmount: _fee, debtType, ...rest } = data;
  if (debtType !== undefined) changeDirection(debt, debtType);
  debt.update(rest);
  if (totalAmount !== undefined) changeAmount(debt, totalAmount);
}

async function assertNewLinks(
  manager: EntityManager,
  debt: Debt,
  { transactionId, sourceTransactionId }: UpdateDebtCommand['data'],
): Promise<void> {
  await assertOwnRecords(manager, debt.userId, [
    transactionId === debt.transactionId ? null : transactionId,
    sourceTransactionId === debt.sourceTransactionId ? null : sourceTransactionId,
  ]);
}
