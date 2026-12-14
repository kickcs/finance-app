import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import type { Debt } from '../model/types';

export interface CurrencySum {
  currency: string;
  amount: number;
}

/** Суммы по валютам в порядке первого появления: разные валюты не складываются. */
export function sumByCurrency(
  debts: readonly Debt[],
  pick: (debt: Debt) => number = (debt) => debt.remaining_amount,
): CurrencySum[] {
  const sums = new Map<string, number>();
  for (const debt of debts) {
    const currency = debt.currency || DEFAULT_CURRENCY;
    sums.set(currency, (sums.get(currency) ?? 0) + pick(debt));
  }
  return [...sums].map(([currency, amount]) => ({ currency, amount }));
}
