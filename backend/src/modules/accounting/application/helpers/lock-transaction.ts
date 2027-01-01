import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Transaction } from '../../domain/aggregates/transaction';
import type { ITransactionRepository } from '../../domain/repositories/transaction.repository.interface';

/** Операцию изменили, пока правка ждала её замка. */
export class RecordChangedException extends ConflictException {
  constructor() {
    super('Операция только что изменилась, повторите действие');
  }
}

/** Вторую часть добавили или убрали, пока ждали замка: заперта уже не та пара. */
export function assertSamePayment(
  found: { paymentGroupId: string | null },
  locked: { paymentGroupId: string | null } | undefined,
): void {
  if (locked?.paymentGroupId !== found.paymentGroupId) throw new RecordChangedException();
}

/**
 * Операция `found` и вторая часть её оплаты, перечитанные под замком до конца транзакции. Правка и
 * удаление откатывают прежнюю сумму: взятая до замка, она откатилась бы дважды при повторном запросе.
 * Обе части запираются одним запросом в порядке id, а до счетов — так замки берут все операции.
 */
export async function lockTransactionWithSibling(
  repository: ITransactionRepository,
  found: Transaction,
  manager: EntityManager,
): Promise<{ transaction: Transaction; sibling: Transaction | null }> {
  const pair = await repository.findPaymentSibling(found, manager);
  const ids = pair ? [found.id, pair.id] : [found.id];
  const locked = await repository.findByIdsForUpdate(ids, found.userId, manager);

  const transaction = locked.find((row) => row.id === found.id);
  if (!transaction) throw new NotFoundException('Transaction not found');
  assertSamePayment(found, transaction);
  return { transaction, sibling: locked.find((row) => row.id === pair?.id) ?? null };
}
