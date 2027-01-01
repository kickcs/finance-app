import { ConflictException } from '@nestjs/common';
import type { Debt } from '../domain/aggregates/debt';

/**
 * Направление задаёт категории платежей возврата. Перевернуть долг, по которому уже возвращали,
 * значит развернуть их в обратную сторону.
 */
export function changeDirection(debt: Debt, debtType: 'given' | 'taken'): void {
  if (debtType === debt.debtTypeValue) return;
  if (debt.hasPayments) {
    throw new ConflictException('По долгу уже есть платежи: изменить направление нельзя');
  }
  debt.update({ debtType });
}
