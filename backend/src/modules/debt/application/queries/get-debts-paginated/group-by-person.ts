import type { Debt } from '../../../domain/aggregates/debt';
import { personKey } from '../../../domain/person-key';

export interface DebtGroup {
  /** Написание самого нового долга группы. */
  personName: string;
  debtType: 'given' | 'taken';
  debts: Debt[];
}

/** Последняя группа страницы: следующая начинается сразу за ней. */
export interface DebtGroupCursor {
  personName: string;
  debtType: string;
  createdAt: string;
}

/** Долги от новых к старым — в группы «человек и направление», сначала с самым новым долгом. */
export function groupByPerson(debts: readonly Debt[]): DebtGroup[] {
  const groups = new Map<string, DebtGroup>();
  for (const debt of debts) {
    const key = `${debt.debtTypeValue}:${personKey(debt.personName)}`;
    const group = groups.get(key);
    if (group) group.debts.push(debt);
    else {
      groups.set(key, {
        personName: debt.personName ?? '',
        debtType: debt.debtTypeValue,
        debts: [debt],
      });
    }
  }
  return [...groups.values()].sort((a, b) => compare(cursorOf(a), cursorOf(b)));
}

export function groupsAfter(groups: readonly DebtGroup[], cursor: DebtGroupCursor): DebtGroup[] {
  return groups.filter((group) => compare(cursorOf(group), cursor) > 0);
}

export function cursorOf({ personName, debtType, debts }: DebtGroup): DebtGroupCursor {
  return { personName, debtType, createdAt: debts[0].createdAt.toISOString() };
}

function compare(a: DebtGroupCursor, b: DebtGroupCursor): number {
  const byDate = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  return (
    byDate ||
    compareText(personKey(a.personName), personKey(b.personName)) ||
    compareText(a.debtType, b.debtType)
  );
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
