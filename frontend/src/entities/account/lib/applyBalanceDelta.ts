import type { AccountWithBalances } from '@/shared/api/database.types';
import { roundAmount } from '@/shared/lib/format/currency';

/** Сдвигает остаток одного счёта в одной валюте; остальные счета возвращает как есть. */
export function applyBalanceDelta(
  accounts: AccountWithBalances[],
  { accountId, currency, delta }: { accountId: string; currency: string; delta: number },
): AccountWithBalances[] {
  return accounts.map((account) =>
    account.id === accountId
      ? {
          ...account,
          balances: account.balances.map((b) =>
            b.currency === currency
              ? { ...b, balance: roundAmount(b.balance + delta, currency) }
              : b,
          ),
        }
      : account,
  );
}
