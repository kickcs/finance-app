import { formatDate } from '@/shared/lib/format/date';
import { buildDebtName, type Debt } from '../model/types';

/**
 * Как назвать один долг среди долгов того же человека: у всех них одно имя человека,
 * поэтому различает их комментарий, своё имя или, на худой конец, дата.
 */
export function getDebtTitle(debt: Debt): string {
  if (debt.is_private) return '•••';
  const note = debt.description?.split('\n')[0]?.trim();
  if (note) return note;
  const name = debt.name.trim();
  const person = debt.person_name?.trim() ?? '';
  const isAutoName = !name || name === person || name === buildDebtName(debt.debt_type, person);
  return isAutoName ? `Долг от ${formatDate(debt.created_at, { format: 'short' })}` : name;
}

/** Старые первыми, при равной дате — по id: тот же порядок, в котором сервер гасит долги. */
export function sortDebtsOldestFirst<T extends Pick<Debt, 'id' | 'created_at'>>(
  debts: readonly T[],
): T[] {
  return [...debts].sort((a, b) => {
    const byDate = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    if (byDate !== 0) return byDate;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
