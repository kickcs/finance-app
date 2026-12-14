import type { Debt } from '../model/types';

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
