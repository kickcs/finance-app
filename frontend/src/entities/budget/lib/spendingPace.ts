/**
 * Темп трат против бюджета. Один расчёт на график «Темп расходов» и полосу
 * сводки аналитики: порознь они расходились и в плане, и в вердикте.
 */

/**
 * Доля периода, прошедшая к концу дня `day` (дни считаются с единицы).
 * Сегодняшний день считается прошедшим — как последняя точка графика темпа.
 */
export function elapsedShare(day: number, totalDays: number): number {
  if (totalDays <= 0) return 1;
  return Math.min(1, Math.max(0, day / totalDays));
}

export type PaceZone = 'success' | 'warning' | 'danger';

/** До 80% плана — с запасом, до 100% — впритык, дальше траты обгоняют план. */
export function paceZone(actual: number, ideal: number): PaceZone {
  const ratio = ideal > 0 ? actual / ideal : 0;
  if (ratio <= 0.8) return 'success';
  if (ratio <= 1) return 'warning';
  return 'danger';
}
