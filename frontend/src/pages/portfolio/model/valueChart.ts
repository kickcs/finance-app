import type { PortfolioValuePoint } from '@/entities/crypto';

/** Меньше недели точек — линия ещё ни о чём не говорит. */
export const MIN_CHART_POINTS = 7;

export function daysUntilChart(points: readonly PortfolioValuePoint[]): number {
  return Math.max(0, MIN_CHART_POINTS - points.length);
}

/** Снимок хранит календарный день; через Date.parse он стал бы полуночью UTC и сместил подпись. */
export function pointDate(point: PortfolioValuePoint): Date {
  const [y, m, d] = point.date.split('-').map(Number);
  return new Date(y, m - 1, d);
}
