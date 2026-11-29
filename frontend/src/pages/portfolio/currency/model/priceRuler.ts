import type { ProfitTone } from '@/entities/crypto';

/** Половина шкалы — минимум ±50% от средней; большее отклонение раздвигает её с запасом. */
const MIN_HALF_RANGE = 0.5;
const HALF_RANGE_HEADROOM = 1.15;
/** Отклонение меньше десятой процента читается как «на уровне средней». */
const FLAT_PERCENT = 0.05;

export interface PriceRuler {
  average: number;
  current: number;
  /** Положение меток, 0..1. Средняя — посередине: слева убыток, справа прибыль. */
  averageAt: number;
  currentAt: number;
  tone: ProfitTone;
  /** Цена сейчас относительно средней, %. */
  changePercent: number;
  /** На сколько процентов цене нужно вырасти до средней; только при убытке. */
  toBreakEvenPercent: number | null;
}

export function priceRuler(average: number | null, current: number | null): PriceRuler | null {
  if (average === null || current === null || average <= 0 || current <= 0) return null;
  const ratio = current / average;
  const halfRange = Math.max(MIN_HALF_RANGE, Math.abs(ratio - 1) * HALF_RANGE_HEADROOM);
  const changePercent = (current / average - 1) * 100;
  const tone: ProfitTone =
    Math.abs(changePercent) < FLAT_PERCENT ? 'flat' : changePercent > 0 ? 'profit' : 'loss';
  return {
    average,
    current,
    averageAt: 0.5,
    currentAt: 0.5 + (ratio - 1) / (2 * halfRange),
    tone,
    changePercent,
    toBreakEvenPercent: tone === 'loss' ? (average / current - 1) * 100 : null,
  };
}
