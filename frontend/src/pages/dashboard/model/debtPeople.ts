import { groupDebtsByPerson } from '@/entities/debt/lib/groupDebtsByPerson';
import { getDebtSplit, type Debt, type DebtDirection } from '@/entities/debt/model/types';
import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import type { CurrencyConverter } from '@/entities/currency';

export interface DebtPerson {
  key: string;
  personName: string;
  direction: DebtDirection;
  /** Остаток в валюте пользователя. */
  remaining: number;
  /** Доля уже возвращённого, от 0 до 1. Прощённое возвратом не считается. */
  repaid: number;
  debts: Debt[];
  hasPrivate: boolean;
}

/**
 * Люди для ряда долгов на главной: человек с долгами в обе стороны попадает в оба
 * ряда. Сначала «вам должны», внутри стороны — по убыванию остатка.
 */
export function summarizeDebtPeople(debts: Debt[], convert: CurrencyConverter): DebtPerson[] {
  return groupDebtsByPerson(debts, convert)
    .map((group) => {
      let total = 0;
      let paid = 0;
      for (const debt of group.debts) {
        const currency = debt.currency || DEFAULT_CURRENCY;
        total += convert(debt.total_amount, currency);
        paid += convert(getDebtSplit(debt).paid, currency);
      }
      return {
        key: `${group.personName}_${group.debtType}`,
        personName: group.personName,
        direction: group.debtType,
        remaining: group.totalRemaining,
        repaid: total > 0 ? Math.min(1, Math.max(0, paid / total)) : 0,
        debts: group.debts,
        hasPrivate: group.hasPrivate,
      };
    })
    .sort((a, b) => {
      if (a.direction !== b.direction) return a.direction === 'given' ? -1 : 1;
      return b.remaining - a.remaining;
    });
}
