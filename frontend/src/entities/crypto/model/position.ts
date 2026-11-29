import type { PortfolioPosition } from './types';

/** Тот же порог, что у бэкенда: остаток меньше него считается нулём. */
const QUANTITY_EPSILON = 1e-8;

/** Проданная целиком валюта остаётся в ответе ради реализованной прибыли, но доли у неё нет. */
export function isOpenPosition(position: PortfolioPosition): boolean {
  return Math.abs(position.quantity) > QUANTITY_EPSILON;
}
