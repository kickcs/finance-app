import { ConflictException } from '@nestjs/common';
import { roundToCurrency } from '../../../shared/domain/value-objects';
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

/**
 * Возвращённое остаётся возвращённым, поэтому остаток идёт за суммой. Закрытый долг получил бы
 * остаток, а сумма не больше возвращённой — открытый долг, по которому нечего платить.
 */
export function changeAmount(debt: Debt, amount: number): void {
  const next = roundToCurrency(amount, debt.currency);
  if (next === debt.totalAmountValue) return;
  if (debt.isClosed) {
    throw new ConflictException('Долг закрыт: чтобы изменить сумму, сначала отмените закрытие');
  }
  if (debt.hasPayments && next <= debt.totalAmountValue - debt.remainingAmountValue) {
    throw new ConflictException('По долгу уже вернули не меньше: сумма должна быть больше');
  }
  debt.changeTotalAmount(next);
}
