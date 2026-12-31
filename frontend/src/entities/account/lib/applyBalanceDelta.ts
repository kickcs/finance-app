import type { AccountWithBalances } from '@/shared/api/database.types';

/** Сдвигает остаток одного счёта в одной валюте; остальные счета возвращает как есть. */
export function applyBalanceDelta(
  accounts: AccountWithBalances[],
  accountId: string | null | undefined,
  currency: string | null | undefined,
  delta: number,
): AccountWithBalances[] {
  return accounts.map((account) =>
    account.id === accountId
      ? {
          ...account,
          balances: account.balances.map((b) =>
            b.currency === currency ? { ...b, balance: b.balance + delta } : b,
          ),
        }
      : account,
  );
}
