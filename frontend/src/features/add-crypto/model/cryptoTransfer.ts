import type { QueryClient } from '@tanstack/vue-query';
import type { TransactionInsert } from '@/shared/api/database.types';
import { invalidateAccountRelated, invalidateTransactionRelated } from '@/shared/api/invalidation';
import { CATEGORY_IDS } from '@/shared/config/categoryIds';

export interface CryptoTransferInput {
  userId: string;
  fromAccountId: string;
  amount: number;
  currency: string;
  /** Тот же счёт — конвертация внутри места. */
  toAccountId: string;
  toAmount: number;
  toCurrency: string;
  date: string;
  description?: string | null;
}

/** Покупка, перевод на место и конвертация — один и тот же перевод с валютой на каждой стороне. */
export function cryptoTransferPayload(input: CryptoTransferInput): TransactionInsert {
  return {
    user_id: input.userId,
    account_id: input.fromAccountId,
    category_id: CATEGORY_IDS.TRANSFER,
    type: 'transfer',
    amount: input.amount,
    currency: input.currency,
    description: input.description ?? null,
    date: input.date,
    to_account_id: input.toAccountId,
    to_amount: input.toAmount,
    to_currency: input.toCurrency,
  };
}

/** Операции и балансы после записи; сбой обновления саму запись не отменяет. */
export async function refreshAfterCryptoRecord(queryClient: QueryClient, userId: string) {
  try {
    await Promise.all([
      invalidateTransactionRelated(queryClient, userId),
      invalidateAccountRelated(queryClient, userId),
    ]);
  } catch (e) {
    console.error('Failed to refresh after crypto record:', e);
  }
}
