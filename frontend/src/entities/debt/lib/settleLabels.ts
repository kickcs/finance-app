import { pastVerb } from '@/shared/lib/format/personName';
import type { DebtDirection } from '../model/types';

/** Глагол расчёта: за человека — в его роде («Вернула»), за себя — «Отдал». */
export function settleVerb(direction: DebtDirection, personName: string): string {
  return direction === 'given' ? pastVerb(personName, 'Вернул') : 'Отдал';
}

export const FORGIVE_LABEL = 'Простить остаток';

/** Отрабатывает должник: человек — в своём роде, вы — «Отработали». */
export function workOffLabel(direction: DebtDirection, personName: string): string {
  return direction === 'given'
    ? `${pastVerb(personName, 'Отработал')} вместо денег`
    : 'Отработали вместо денег';
}
