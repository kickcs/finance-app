import type { QueryClient } from '@tanstack/vue-query';
// Ключи — по прямым путям: barrel сущности притащил бы сюда её компоненты.
import { transactionQueryKeys } from '@/entities/transaction/api/queryKeys';
import { accountQueryKeys } from '@/entities/account/api/queryKeys';
import { budgetQueryKeys } from '@/entities/budget/api/queryKeys';
import { debtQueryKeys } from '@/entities/debt/api/queryKeys';
import { recurringSubscriptionQueryKeys } from '@/entities/recurring-subscription/api/queryKeys';
import { importedTransactionQueryKeys } from '@/entities/imported-transaction/api/queryKeys';
import { cryptoQueryKeys } from '@/entities/crypto/api/queryKeys';

/**
 * Invalidate all transaction-related caches.
 * Covers: infinite (all), recent, count, summary, analyticsStats, dailyStats, budgets, portfolio.
 *
 * Uses broad prefix keys (e.g. infinitePrefix covers both user-scoped and account-scoped infinite queries).
 */
export async function invalidateTransactionRelated(
  queryClient: QueryClient,
  userId: string,
): Promise<void> {
  await Promise.all([
    // Covers: infinite(userId, filters) + infiniteByAccount(accountId)
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.infinitePrefix(),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.recentPrefix(userId),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.countPrefix(),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.summaryPrefix(),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.analyticsStatsPrefix(),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.dailyStatsPrefix(),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.hashtags(userId),
    }),
    queryClient.invalidateQueries({
      queryKey: budgetQueryKeys.all,
    }),
    // Портфель считается из истории операций: любая правка задним числом меняет среднюю цену.
    queryClient.invalidateQueries({
      queryKey: cryptoQueryKeys.portfolioPrefix(),
    }),
  ]);
}

/**
 * Invalidate all debt-related caches (debts + transactions + accounts).
 */
export async function invalidateDebtRelated(
  queryClient: QueryClient,
  userId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: debtQueryKeys.all }),
    invalidateTransactionRelated(queryClient, userId),
    invalidateAccountRelated(queryClient, userId),
  ]);
}

/**
 * Invalidate all subscription-related caches.
 * Auto-charge debits an account and creates a transaction, so balances and
 * transactions caches must also flush after any subscription mutation.
 */
export async function invalidateSubscriptionRelated(
  queryClient: QueryClient,
  userId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: recurringSubscriptionQueryKeys.all }),
    invalidateAccountRelated(queryClient, userId),
    invalidateTransactionRelated(queryClient, userId),
  ]);
}

/**
 * Invalidate all account-related caches (accounts with balances + portfolio + card divergences).
 */
export async function invalidateAccountRelated(
  queryClient: QueryClient,
  userId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: accountQueryKeys.list(userId),
    }),
    queryClient.invalidateQueries({
      queryKey: importedTransactionQueryKeys.divergences(userId),
    }),
    queryClient.invalidateQueries({
      queryKey: cryptoQueryKeys.portfolioPrefix(),
    }),
  ]);
}
