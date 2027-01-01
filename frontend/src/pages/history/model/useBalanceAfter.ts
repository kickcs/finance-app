import { computed, type ComputedRef, type Ref } from 'vue';
import type { AccountWithBalances } from '@/entities/account';
import { recordedChanges, type Transaction } from '@/entities/transaction';
import { roundAmount } from '@/shared/lib/format/currency';

/**
 * Computes balance_after for each transaction by walking backwards
 * from current account balances.
 *
 * Only meaningful when no filters are active (full transaction set).
 */
export function useBalanceAfter(
  accounts: Ref<AccountWithBalances[]> | ComputedRef<AccountWithBalances[]>,
  displayedTransactions: ComputedRef<Transaction[]>,
  isFilterActive: ComputedRef<boolean>,
) {
  const balanceAfterMap = computed(() => {
    const map = new Map<string, number>();
    if (isFilterActive.value) return map;

    const running = new Map<string, number>();
    const keyOf = (accountId: string, currency: string) => `${accountId}_${currency}`;
    for (const acc of accounts.value) {
      for (const b of acc.balances) running.set(keyOf(acc.id, b.currency), b.balance);
    }

    for (const tx of displayedTransactions.value) {
      const after = running.get(keyOf(tx.account_id, tx.currency));
      if (after !== undefined) map.set(tx.id, after);
      for (const { accountId, currency, delta } of recordedChanges(tx)) {
        const key = keyOf(accountId, currency);
        const balance = running.get(key);
        if (balance !== undefined) running.set(key, roundAmount(balance - delta, currency));
      }
    }

    return map;
  });

  function getBalanceAfter(txId: string): number | undefined {
    return balanceAfterMap.value.get(txId);
  }

  return { getBalanceAfter };
}
