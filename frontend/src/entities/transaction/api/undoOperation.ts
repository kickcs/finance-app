import type { QueryClient } from '@tanstack/vue-query';
import { HttpError } from '@/shared/api/http';
import type { Transaction } from '@/shared/api/database.types';
import { paymentGroupIds } from '../lib/paymentGroup';
import { removeTransactionsFromCaches } from './transactionCache';
import { transactionsApi } from './transactionsApi';

/** «Отменить» только что записанную операцию. Уже удалённую из истории отменять нечего. */
export async function undoOperation(
  queryClient: QueryClient,
  userId: string,
  operation: Transaction,
): Promise<void> {
  try {
    await transactionsApi.delete(operation.id);
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 404)) throw e;
  }
  removeTransactionsFromCaches(queryClient, userId, paymentGroupIds(operation));
}
