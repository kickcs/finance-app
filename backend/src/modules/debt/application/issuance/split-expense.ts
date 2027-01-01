import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Debt } from '../../domain/aggregates/debt';
import { defaultDebtName } from '../../domain/debt-name';
import { isFiatCurrencyCode } from '../../../../shared/domain/value-objects';
import { CreateTransactionCommand } from '../../../accounting/application/commands/create-transaction/create-transaction.command';
import { isServiceCategoryId } from '../../../accounting/domain/constants/default-categories';
import type { SplitExpenseCommand } from '../commands/split-expense/split-expense.command';
import { assertSharesFit, sumOf, type ExpenseShares } from '../linked-records';
import { findRecord, findRecordParts, type LedgerRecord } from '../record-locks';
import { lockIssuance, type IssuanceDeps } from './issuance-deps';
import { RecordedOtherwise } from './recorded-otherwise';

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
    await lockIssuance(manager, userId, [expense.id]);
    const recorded = await findSplit(deps, userId, expense.id, participants.length > 0, manager);
    if (recorded) return recorded;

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

/** Долги участников, если под этим id уже записан такой же расход. */
async function findSplit(
  deps: IssuanceDeps,
  userId: string,
  id: string,
  wantsShares: boolean,
  manager: EntityManager,
): Promise<Debt[] | null> {
  const record = (await findRecord(manager, id)) ?? null;
  if (record && record.userId !== userId) {
    throw new ConflictException('Операция с таким id уже есть');
  }
  const debts = await deps.linkedRecords.debtsUnder(id, record, userId, manager);
  if (!record && debts.length === 0) return null;

  const isExpense =
    record?.type === 'expense' && debts.every((debt) => debt.sourceTransactionId !== null);
  if (!isExpense || (wantsShares && debts.length === 0)) {
    throw new RecordedOtherwise(record?.id ?? null, debts);
  }
  return debts;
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

/** Обе части расхода против долгов его участников. */
export async function sharesOf(
  manager: EntityManager,
  expense: LedgerRecord,
  participants: readonly Debt[],
): Promise<ExpenseShares> {
  const parts = await findRecordParts(manager, expense);
  const sum = (amounts: number[]) => sumOf(amounts, expense.currency);
  return {
    total: sum(parts.map((part) => part.amount)),
    shares: sum(participants.map((debt) => debt.totalAmountValue)),
  };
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
