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

/** Название в кавычках для подсказок и тостов; длинный комментарий в одну строку не влезет. */
export function quoteDebtTitle(debt: Debt): string {
  const title = getDebtTitle(debt);
  return `«${title.length > 24 ? `${title.slice(0, 23).trimEnd()}…` : title}»`;
}
