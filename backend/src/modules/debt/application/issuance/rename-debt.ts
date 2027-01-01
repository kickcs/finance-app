import type { Debt } from '../../domain/aggregates/debt';
import { defaultDebtName } from '../../domain/debt-name';

/**
 * Новое имя долга после смены человека или направления. `undefined` — имя не трогать: его задал
 * пользователь или чек.
 */
export function renameFor(
  debt: Debt,
  next: { personName?: string | null; debtType?: 'given' | 'taken' },
): string | undefined {
  const { personName, debtTypeValue, name } = debt;
  if (!personName || name !== defaultDebtName(debtTypeValue, personName)) return undefined;
  const nextPerson = next.personName === undefined ? personName : next.personName;
  return nextPerson ? defaultDebtName(next.debtType ?? debtTypeValue, nextPerson) : undefined;
}
