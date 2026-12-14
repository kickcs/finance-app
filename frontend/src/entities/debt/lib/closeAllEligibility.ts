import { DEFAULT_CURRENCY } from '@/shared/config/currency';
import type { Debt } from '@/shared/api/database.types';

/** Остатки в разных валютах не складываются — «Закрыть все» принимает такие долги только целиком. */
export function hasMixedCurrencies(debts: Debt[]): boolean {
  return new Set(debts.map((d) => d.currency || DEFAULT_CURRENCY)).size > 1;
}
