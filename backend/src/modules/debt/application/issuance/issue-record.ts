import type { Debt } from '../../domain/aggregates/debt';
import { DEBT_CATEGORY_IDS } from '../../../accounting/domain/constants/default-categories';

/** Какой записью истории выглядит выдача: «дал» — расход, «взял» — доход. */
export function issueRecordOf(debt: Debt): {
  type: 'expense' | 'income';
  categoryId: string;
  defaultDescription: string;
} {
  const person = debt.personName ?? debt.name;
  return debt.debtTypeValue === 'given'
    ? {
        type: 'expense',
        categoryId: DEBT_CATEGORY_IDS.GIVEN,
        defaultDescription: `Дал в долг: ${person}`,
      }
    : {
        type: 'income',
        categoryId: DEBT_CATEGORY_IDS.TAKEN,
        defaultDescription: `Взял в долг: ${person}`,
      };
}
