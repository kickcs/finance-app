import type { QueryClient } from '@tanstack/vue-query';
import { transactionQueryKeys } from '@/entities/transaction';
import { accountQueryKeys } from '@/entities/account';
import { accountBalanceQueryKeys } from '@/entities/account-balance';
import { budgetQueryKeys } from '@/entities/budget';
import { debtQueryKeys } from '@/entities/debt';
import { recurringSubscriptionQueryKeys } from '@/entities/recurring-subscription';
import { cryptoQueryKeys } from '@/entities/crypto/api/queryKeys';

/**
 * Invalidate all transaction-related caches.
 * Covers: list, infinite (all), monthlyStats, recent, count, summary, analyticsStats, dailyStats.
 *
 * Uses broad prefix keys (e.g. infinitePrefix covers both user-scoped and account-scoped infinite queries).
 */
export async function invalidateTransactionRelated(
  queryClient: QueryClient,
  userId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.list(userId),
    }),
    // Covers: infinite(userId, filters) + infiniteByAccount(accountId)
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.infinitePrefix(),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.monthlyStatsPrefix(),
    }),
    queryClient.invalidateQueries({
      queryKey: transactionQueryKeys.recent(userId),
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
 * Invalidate all account-related caches (accounts + balances).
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
      queryKey: accountBalanceQueryKeys.all,
    }),
    queryClient.invalidateQueries({
      queryKey: cryptoQueryKeys.portfolioPrefix(),
    }),
  ]);
}
