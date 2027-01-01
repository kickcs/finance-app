import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Debt } from '../../domain/aggregates/debt';
import { defaultDebtName } from '../../domain/debt-name';
import { isFiatCurrencyCode } from '../../../../shared/domain/value-objects';
import { CreateTransactionCommand } from '../../../accounting/application/commands/create-transaction/create-transaction.command';
import type { CreateDebtCommand } from '../commands/create-debt/create-debt.command';
import type { IssueDebtCommand } from '../commands/issue-debt/issue-debt.command';
import { findRecord } from '../record-locks';
import { chargeFee } from './debt-fee';
import { issueRecordOf } from './issue-record';
import { lockIssuance, type IssuanceDeps } from './issuance-deps';
import { RecordedOtherwise } from './recorded-otherwise';

function assertFiat(currency: string): void {
  // Расчёты по долгу не должны зависеть от курса.
  if (!isFiatCurrencyCode(currency)) {
    throw new BadRequestException('Долг в криптовалюте завести нельзя');
  }
}

/** Долг, его операция и комиссия одной транзакцией. Повтор с тем же id отдаёт записанный долг. */
export async function issueDebt(deps: IssuanceDeps, command: IssueDebtCommand): Promise<Debt> {
  const { userId, data } = command;
  assertFiat(data.currency);
  if (data.transactionId && !data.accountId) {
    throw new BadRequestException('Выберите счёт, с которого проведена операция');
  }
  if (!data.transactionId && data.feeAmount > 0) {
    throw new BadRequestException('Комиссия бывает только у долга с операцией');
  }

  return deps.dataSource.transaction(async (manager) => {
    await lockIssuance(manager, userId, [data.id, data.transactionId]);
    const recorded = await findIssued(deps, command, manager);
    if (recorded) return recorded;

    const debt = Debt.create({
      id: data.id,
      userId,
      name: data.name ?? defaultDebtName(data.debtType, data.personName),
      totalAmount: data.amount,
      currency: data.currency,
      debtType: data.debtType,
      personName: data.personName,
      accountId: data.accountId,
      nextPaymentDate: data.nextPaymentDate,
      createdAt: data.date,
      description: data.description,
    });
    debt.update({ isPrivate: data.isPrivate });

    if (data.transactionId) {
      await writeIssueRecord(deps, debt, data.transactionId, manager);
      if (data.feeAmount > 0) await chargeFee(deps.commandBus, debt, data.feeAmount, manager);
    } else if (data.accountId) {
      await assertOwnAccount(manager, userId, data.accountId);
    }
    await deps.debtRepository.save(debt, manager);
    return debt;
  });
}

/** Прежний вход: операцию, если она есть, клиент уже записал сам отдельным запросом. */
export async function recordDebt(deps: IssuanceDeps, command: CreateDebtCommand): Promise<Debt> {
  const { userId, transactionId, sourceTransactionId } = command;
  assertFiat(command.currency);

  const debt = Debt.create({ ...command, id: crypto.randomUUID() });
  debt.update({
    transactionId,
    sourceTransactionId,
    remainingAmount: command.remainingAmount,
    isPrivate: command.isPrivate,
  });

  return deps.dataSource.transaction(async (manager) => {
    await assertOwnRecords(manager, userId, [transactionId, sourceTransactionId]);
    if (command.accountId) await assertOwnAccount(manager, userId, command.accountId);
    if (command.feeAmount) await chargeFee(deps.commandBus, debt, command.feeAmount, manager);
    await deps.debtRepository.save(debt, manager);
    return debt;
  });
}

/** Операции, на которые ссылается долг, свои и до конца транзакции не исчезнут. */
export async function assertOwnRecords(
  manager: EntityManager,
  userId: string,
  recordIds: readonly (string | null | undefined)[],
): Promise<void> {
  const ids = [...new Set(recordIds.filter((id) => !!id))];
  if (ids.length === 0) return;
  const rows = await manager.query<unknown[]>(
    'SELECT id FROM transactions WHERE id = ANY($1::uuid[]) AND user_id = $2 ORDER BY id FOR SHARE',
    [ids, userId],
  );
  if (rows.length < ids.length) {
    throw new NotFoundException('Операция, к которой привязан долг, не найдена');
  }
}

async function findIssued(
  deps: IssuanceDeps,
  { userId, data }: IssueDebtCommand,
  manager: EntityManager,
): Promise<Debt | null> {
  const debt = await deps.debtRepository.findById(data.id, manager);
  if (debt?.userId === userId) return debt;
  if (debt) throw new ConflictException('Долг с таким id уже есть');
  for (const key of new Set([data.id, data.transactionId])) {
    const record = key ? await findRecord(manager, key) : undefined;
    if (!record) continue;
    if (record.userId !== userId) throw new ConflictException('Операция с таким id уже есть');
    const debts = await deps.linkedRecords.debtsUnder(record.id, record, userId, manager);
    throw new RecordedOtherwise(record.id, debts);
  }
  return null;
}

async function writeIssueRecord(
  deps: IssuanceDeps,
  debt: Debt,
  id: string,
  manager: EntityManager,
): Promise<void> {
  const { type, categoryId, defaultDescription } = issueRecordOf(debt);
  await deps.commandBus.execute(
    new CreateTransactionCommand(
      debt.userId,
      debt.accountId!,
      categoryId,
      debt.totalAmountValue,
      debt.currency,
      type,
      debt.createdAt,
      debt.description ?? defaultDescription,
      true,
      undefined,
      undefined,
      undefined,
      debt.id,
      undefined,
      manager,
      false,
      undefined,
      undefined,
      id,
    ),
  );
  debt.setTransactionId(id);
}

export async function assertOwnAccount(
  manager: EntityManager,
  userId: string,
  accountId: string,
): Promise<void> {
  const rows = await manager.query<{ user_id: string }[]>(
    'SELECT user_id FROM accounts WHERE id = $1',
    [accountId],
  );
  if (rows.length === 0) throw new NotFoundException('Счёт не найден');
  if (rows[0].user_id !== userId) throw new ForbiddenException('Это чужой счёт');
}
