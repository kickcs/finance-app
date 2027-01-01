import type { IExchangeRateCache } from '../../../exchange/application/services/exchange-rate-cache.service';
import { roundToCurrency } from '../../../../shared/domain/value-objects';

/** Cap displayed percentage to avoid absurd UI values. */
export const MAX_PERCENTAGE = 999;

/** Compute capped budget usage percentage. */
export function calcBudgetPercentage(spent: number, budgetAmount: number): number {
  return Math.min(Math.round((spent / budgetAmount) * 100), MAX_PERCENTAGE);
}

/**
 * Траты в валюте бюджета. Сумма без курса в итог не входит, а не считается один к одному;
 * итог тогда неполный — как у криптовалюты без курса (ADR 0003).
 */
export function convertExpensesToCurrency(
  expenseByCurrency: Record<string, number>,
  targetCurrency: string,
  cache: IExchangeRateCache,
): { spent: number; isIncomplete: boolean } {
  let total = 0;
  let isIncomplete = false;
  for (const [currency, amount] of Object.entries(expenseByCurrency)) {
    const rate = currency === targetCurrency ? 1 : cache.resolve(currency, targetCurrency)?.rate;
    if (rate !== undefined) total += amount * rate;
    else if (amount !== 0) isIncomplete = true;
  }
  return { spent: roundToCurrency(total, targetCurrency), isIncomplete };
}
