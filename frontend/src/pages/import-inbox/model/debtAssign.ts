import type { DebtDirection } from '@/entities/debt';
import { roundAmount } from '@/shared/lib/format/currency';

/** Черновик пометки импортированной операции как долга на человека. */
export interface DebtAssignState {
  personName: string;
  /** Комиссия за перевод — вычитается из суммы долга (только при выдаче). */
  fee: number;
}

export function emptyDebtAssign(): DebtAssignState {
  return { personName: '', fee: 0 };
}

/**
 * Направление долга по типу импортированной операции: расход → «дал в долг»,
 * доход → «взял в долг». Перевод долгом быть не может.
 */
export function debtDirectionForType(
  type: 'expense' | 'income' | 'transfer',
): DebtDirection | null {
  if (type === 'expense') return 'given';
  if (type === 'income') return 'taken';
  return null;
}

/** Сумма долга за вычетом комиссии; в минус не уходит. */
export function debtNetAmount(total: number, fee: number, currency: string): number {
  return Math.max(0, roundAmount(total - fee, currency));
}

/** Fee-часть валидации — отдельно, чтобы шторка могла подсказывать реактивно. */
export function validateFee(fee: number, totalAmount: number): string | null {
  if (fee < 0) return 'Комиссия не может быть отрицательной';
  if (fee >= totalAmount) return 'Комиссия должна быть меньше суммы';
  return null;
}

/**
 * Валидация черновика перед созданием долга. Возвращает русский текст ошибки
 * или null, если всё в порядке.
 */
export function validateDebtAssign(
  state: DebtAssignState,
  totalAmount: number,
  direction: DebtDirection,
): string | null {
  if (!state.personName.trim()) {
    return direction === 'given'
      ? 'Укажите, кому вы дали в долг'
      : 'Укажите, у кого вы взяли в долг';
  }
  return validateFee(state.fee, totalAmount);
}
