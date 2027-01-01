import { BadRequestException } from '@nestjs/common';
import { roundToCurrency } from '../../../../shared/domain/value-objects';

/** Расход целиком (обе части оплаты) и сумма долей его участников. */
export interface ExpenseShares {
  total: number;
  shares: number;
}

/**
 * Доли не больше расхода. У старых записей доли уже бывают больше: такие можно править, пока
 * превышение не растёт.
 */
export function assertSharesFit(
  after: ExpenseShares,
  currency: string,
  before: ExpenseShares = { total: 0, shares: 0 },
): void {
  const excess = ({ total, shares }: ExpenseShares) => roundToCurrency(shares - total, currency);
  if (excess(after) > Math.max(0, excess(before))) {
    throw new BadRequestException('Доли участников больше суммы расхода');
  }
}

export function sumOf(amounts: readonly number[], currency: string): number {
  return roundToCurrency(
    amounts.reduce((sum, amount) => sum + roundToCurrency(amount, currency), 0),
    currency,
  );
}
