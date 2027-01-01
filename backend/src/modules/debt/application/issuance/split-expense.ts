import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Debt } from '../../domain/aggregates/debt';
import { defaultDebtName } from '../../domain/debt-name';
import { isFiatCurrencyCode } from '../../../../shared/domain/value-objects';
import { CreateTransactionCommand } from '../../../accounting/application/commands/create-transaction/create-transaction.command';
import { isServiceCategoryId } from '../../../accounting/domain/constants/default-categories';
import type { SplitExpenseCommand } from '../commands/split-expense/split-expense.command';
import { assertSharesFit, sumOf } from '../linked-records';
import { findRecord, type LedgerRecord } from '../record-locks';
import { lockIssuance, type IssuanceDeps } from './issuance-deps';

/** Расход, из которого участники должны свои доли. */
type Expense = Pick<LedgerRecord, 'id' | 'userId' | 'accountId' | 'currency' | 'date'>;

/** Расход и долги участников одной транзакцией. Повтор с тем же id отдаёт записанные долги. */
export async function splitExpense(
  deps: IssuanceDeps,
  { userId, expense, participants }: SplitExpenseCommand,
): Promise<Debt[]> {
  if (participants.length > 0) assertDivisible('expense', expense);
  assertSharesFit(
    {
      total: expense.amount + (expense.secondPart?.amount ?? 0),
      shares: sumOf(
        participants.map((participant) => participant.amount),
        expense.currency,
      ),
    },
    expense.currency,
  );

  return deps.dataSource.transaction(async (manager) => {
    await lockIssuance(manager, userId);
    const recorded = await findRecord(manager, expense.id);
    if (recorded) {
      if (recorded.userId !== userId) throw new ConflictException('Операция с таким id уже есть');
      const linked = await deps.linkedRecords.lock(recorded, userId, manager);
      if (participants.length > 0 && linked.participants.length === 0) {
        throw new ConflictException('Этот расход уже записан без участников');
      }
      return linked.participants;
    }

    await deps.commandBus.execute(
      new CreateTransactionCommand(
        userId,
        expense.accountId,
        expense.categoryId,
        expense.amount,
        expense.currency,
        'expense',
        expense.date,
        expense.description,
        false,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        manager,
        false,
        expense.secondPart,
        undefined,
        expense.id,
      ),
    );
    const debts: Debt[] = [];
    for (const participant of participants) {
      debts.push(await writeShare(deps, { ...expense, userId }, participant, manager));
    }
    return debts;
  });
}

export async function writeShare(
  deps: IssuanceDeps,
  expense: Expense,
  share: { id?: string; personName: string; amount: number; name?: string },
  manager: EntityManager,
): Promise<Debt> {
  const debt = Debt.create({
    id: share.id ?? crypto.randomUUID(),
    userId: expense.userId,
    name: share.name ?? defaultDebtName('given', share.personName),
    totalAmount: share.amount,
    currency: expense.currency,
    debtType: 'given',
    personName: share.personName,
    accountId: expense.accountId,
    createdAt: expense.date,
  });
  debt.update({ sourceTransactionId: expense.id });
  await deps.debtRepository.save(debt, manager);
  return debt;
}

/** Долги участников бывают только у обычного расхода в обычной валюте. */
export function assertDivisible(
  type: string,
  { currency, categoryId }: Pick<LedgerRecord, 'currency' | 'categoryId'>,
): void {
  if (type !== 'expense' || isServiceCategoryId(categoryId)) {
    throw new BadRequestException('Разделить можно только обычный расход');
  }
  if (!isFiatCurrencyCode(currency)) {
    throw new BadRequestException(
      'Расход в криптовалюте разделить нельзя: долги ведутся только в обычной валюте',
    );
  }
}
