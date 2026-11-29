import { roundToCurrency } from '../../../../shared/domain/value-objects';

export interface PaymentPartReturns {
  amount: number;
  /** Возвраты по долгам, указывающим на эту часть. */
  returned: number;
}

/**
 * Доля возвратов группы на части `part`: свои возвраты плюс излишек пары, но не больше суммы части.
 * Так net каждой части ≥ 0, а сумма net двух частей = итог − возвраты группы.
 */
export function paymentPartReturnedAmount(
  part: PaymentPartReturns,
  sibling: PaymentPartReturns,
  currency: string,
): number {
  const overflow = Math.max(0, roundToCurrency(sibling.returned - sibling.amount, currency));
  return Math.min(part.amount, roundToCurrency(part.returned + overflow, currency));
}
