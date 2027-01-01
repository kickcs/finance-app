import { currencyDecimals, isFiatCurrencyCode, roundAmount } from '@/shared/lib/format/currency';

/**
 * Сколько расхода не разошлось по долям; отрицательное — доли больше расхода, такого не прощаем
 * ни на копейку. Недобор от деления поровну руками — меньше единицы на человека — не в счёт.
 */
export function sharesGap(total: number, shares: number[], currency: string): number {
  const gap = roundAmount(total - shares.reduce((sum, share) => sum + share, 0), currency);
  const rounding = shares.length / 10 ** currencyDecimals(currency);
  return gap > 0 && gap < rounding ? 0 : gap;
}

/** Почему расход в этой валюте не делят; `null` — делят. */
export function undividableReason(currency: string): string | null {
  return isFiatCurrencyCode(currency) ? null : 'Расход в криптовалюте разделить нельзя';
}
