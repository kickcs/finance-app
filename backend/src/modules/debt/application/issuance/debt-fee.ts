import { BadRequestException } from '@nestjs/common';
import type { CommandBus } from '@nestjs/cqrs';
import type { EntityManager } from 'typeorm';
import type { Debt } from '../../domain/aggregates/debt';
import { CreateTransactionCommand } from '../../../accounting/application/commands/create-transaction/create-transaction.command';
import { UpdateTransactionCommand } from '../../../accounting/application/commands/update-transaction/update-transaction.command';
import { DeleteTransactionCommand } from '../../../accounting/application/commands/delete-transaction/delete-transaction.command';
import {
  FEE_CATEGORY_ID,
  FEE_DESCRIPTION,
} from '../../../accounting/domain/constants/default-categories';
import { roundToCurrency } from '../../../../shared/domain/value-objects';

/** Списывает комиссию расходом со счёта и датой долга. Долг сохраняет вызывающий. */
export async function chargeFee(
  commandBus: CommandBus,
  debt: Debt,
  amount: number,
  manager: EntityManager,
): Promise<void> {
  if (!debt.accountId) {
    throw new BadRequestException('Комиссию не с чего списать: у долга нет счёта');
  }
  const id = crypto.randomUUID();
  await commandBus.execute(
    new CreateTransactionCommand(
      debt.userId,
      debt.accountId,
      FEE_CATEGORY_ID,
      amount,
      debt.currency,
      'expense',
      debt.createdAt,
      FEE_DESCRIPTION,
      // Без `debtId`: иначе комиссия попала бы в ленту платежей по долгу как возвращённые деньги.
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      manager,
      false,
      undefined,
      undefined,
      id,
    ),
  );
  debt.setFee(roundToCurrency(amount, debt.currency), id);
}

/**
 * Приводит комиссию к `amount`; запись уже есть — правит её вместе с `moved`, новыми счётом и
 * датой. `hasRecord` — запись найдена: удалённая раньше оставляет на долге висячую ссылку.
 */
export async function changeFee(
  commandBus: CommandBus,
  debt: Debt,
  amount: number,
  { hasRecord, moved }: { hasRecord: boolean; moved: { accountId?: string; date?: Date } },
  manager: EntityManager,
): Promise<void> {
  const changesAmount = amount !== debt.feeAmount;
  const recordId = hasRecord ? debt.feeTransactionId : null;

  if (!recordId) {
    if (!changesAmount) return;
    // Комиссию без связи со своей записью не найти: новая списалась бы вдобавок к ней.
    if (debt.feeAmount > 0 && !debt.feeTransactionId) {
      throw new BadRequestException('Комиссию этого долга изменить нельзя');
    }
    debt.setFee(0, null);
    if (amount > 0) await chargeFee(commandBus, debt, amount, manager);
    return;
  }

  if (amount === 0) {
    await commandBus.execute(new DeleteTransactionCommand(recordId, debt.userId, true, manager));
    debt.setFee(0, null);
    return;
  }
  const data = { ...moved, ...(changesAmount ? { amount } : {}) };
  if (Object.keys(data).length === 0) return;
  await commandBus.execute(
    new UpdateTransactionCommand(recordId, debt.userId, data, true, manager),
  );
  debt.setFee(roundToCurrency(amount, debt.currency), recordId);
}
