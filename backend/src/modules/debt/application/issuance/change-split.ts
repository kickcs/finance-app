import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Debt } from '../../domain/aggregates/debt';
import { isReceiptName } from '../../domain/debt-name';
import { roundToCurrency } from '../../../../shared/domain/value-objects';
import { assertSamePayment } from '../../../accounting/application/helpers/lock-transaction';
import { UpdateTransactionCommand } from '../../../accounting/application/commands/update-transaction/update-transaction.command';
import type { ChangeSplitCommand } from '../commands/change-split/change-split.command';
import { assertSharesFit } from '../linked-records';
import {
  findRecord,
  findRecordParts,
  lockRecordsWithAccounts,
  type LedgerRecord,
} from '../record-locks';
import { lockIssuance, type IssuanceDeps } from './issuance-deps';
import { assertDivisible, sharesOf, writeShare } from './split-expense';

/**
 * Правка расхода и его участников одной транзакцией. Тело запроса — разница: кого в нём нет, тот
 * не меняется. Возвращает долги всех участников после правки.
 */
export async function changeSplit(
  deps: IssuanceDeps,
  command: ChangeSplitCommand,
): Promise<Debt[]> {
  const { userId, transactionId, expense: data } = command;

  return deps.dataSource.transaction(async (manager) => {
    await lockIssuance(manager, userId);
    await deps.recordKeys.lock(
      command.add.map((share) => share.id),
      manager,
    );
    const found = await loadOwnRecord(manager, userId, transactionId);
    const linked = await deps.linkedRecords.lock(found, userId, manager);
    if (linked.isDebtRecord || !isPlain(found)) {
      throw new BadRequestException('Разделить можно только обычный расход');
    }
    const participants = new Map(linked.participants.map((debt) => [debt.id, debt]));
    await lockExpense(manager, found, command, participants);
    const before = await sharesOf(manager, found, linked.participants);

    for (const debtId of command.remove) {
      await removeParticipant(deps, userId, debtId, participants, manager);
    }
    for (const change of command.update) {
      await updateParticipant(deps, change, participants, manager);
    }
    if (data) {
      await deps.commandBus.execute(
        new UpdateTransactionCommand(transactionId, userId, data, false, manager),
      );
    }

    const expense = await loadOwnRecord(manager, userId, transactionId);
    const part = await partOfParticipants(manager, expense, linked.participants);
    const receiptName = linked.participants.find((debt) => isReceiptName(debt.name))?.name;
    for (const added of command.add) {
      if (await isRecorded(deps, added.id, participants, manager)) continue;
      await writeShare(deps, part, { ...added, name: added.name ?? receiptName }, manager);
    }

    const { participants: after } = await deps.linkedRecords.lock(expense, userId, manager);
    if (after.length > 0) assertDivisible(expense.type, expense);
    assertSharesFit(await sharesOf(manager, expense, after), expense.currency, before);
    return [...after].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  });
}

async function loadOwnRecord(
  manager: EntityManager,
  userId: string,
  id: string,
): Promise<LedgerRecord> {
  const record = await findRecord(manager, id);
  if (!record) throw new NotFoundException('Операция не найдена');
  if (record.userId !== userId) throw new ForbiddenException('Это чужая операция');
  return record;
}

/** Новый участник встаёт на ту же часть оплаты, что и прежние, — по чьему бы id ни пришла правка. */
async function partOfParticipants(
  manager: EntityManager,
  expense: LedgerRecord,
  participants: readonly Debt[],
): Promise<LedgerRecord> {
  const used = new Set(participants.map((debt) => debt.sourceTransactionId));
  const parts = await findRecordParts(manager, expense);
  return used.has(expense.id) ? expense : (parts.find((part) => used.has(part.id)) ?? expense);
}

/** Не перевод, не корректировка и не отметка; долги на записи проверяет `isDebtRecord`. */
function isPlain({ type, settlementId, debtId, isInformational }: LedgerRecord): boolean {
  return (type === 'expense' || type === 'income') && !settlementId && !debtId && !isInformational;
}

/** Обе части расхода, комиссии снимаемых долгов и все счета правки: дальше новых замков нет. */
async function lockExpense(
  manager: EntityManager,
  found: LedgerRecord,
  { expense, remove }: ChangeSplitCommand,
  participants: ReadonlyMap<string, Debt>,
): Promise<void> {
  const parts = await findRecordParts(manager, found);
  const locked = await lockRecordsWithAccounts(
    manager,
    [
      ...parts.map((part) => part.id),
      ...remove.map((debtId) => participants.get(debtId)?.feeTransactionId ?? null),
    ],
    [expense?.accountId, expense?.secondPart?.accountId],
  );
  assertSamePayment(
    found,
    locked.find((record) => record.id === found.id),
  );
}

async function removeParticipant(
  deps: IssuanceDeps,
  userId: string,
  debtId: string,
  participants: Map<string, Debt>,
  manager: EntityManager,
): Promise<void> {
  const debt = participants.get(debtId);
  if (!debt) {
    // Повтор запроса: участника уже убрали.
    if (!(await deps.debtRepository.findById(debtId, manager))) return;
    throw new BadRequestException('Этот долг не относится к расходу');
  }
  assertUntouched(debt);
  await deps.settlement.removeDebt(userId, debtId, { manager, keepSource: true });
  participants.delete(debtId);
}

async function updateParticipant(
  deps: IssuanceDeps,
  change: ChangeSplitCommand['update'][number],
  participants: ReadonlyMap<string, Debt>,
  manager: EntityManager,
): Promise<void> {
  const debt = participants.get(change.debtId);
  if (!debt) {
    if (await deps.debtRepository.findById(change.debtId, manager)) {
      throw new BadRequestException('Этот долг не относится к расходу');
    }
    throw new NotFoundException('Долг не найден');
  }
  const personName = change.personName ?? debt.personName;
  const amount = roundToCurrency(change.amount ?? debt.totalAmountValue, debt.currency);
  if (personName === debt.personName && amount === debt.totalAmountValue) return;

  assertUntouched(debt);
  debt.update({ personName });
  debt.changeTotalAmount(amount);
  await deps.debtRepository.save(debt, manager);
}

function assertUntouched(debt: Debt): void {
  if (!debt.hasPayments) return;
  throw new ConflictException(
    `У участника ${debt.personName ?? debt.name} уже есть платежи: изменить или убрать его нельзя`,
  );
}

/** Участник с этим id уже записан прошлым запросом; id другого долга — отказ. */
async function isRecorded(
  deps: IssuanceDeps,
  debtId: string,
  participants: ReadonlyMap<string, Debt>,
  manager: EntityManager,
): Promise<boolean> {
  if (participants.has(debtId)) return true;
  if (await deps.debtRepository.findById(debtId, manager)) {
    throw new ConflictException('Долг с таким id уже есть');
  }
  return false;
}
