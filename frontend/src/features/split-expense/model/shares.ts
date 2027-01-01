import { currencyDecimals, isFiatCurrencyCode, roundAmount } from '@/shared/lib/format/currency';

/** Поровну на `count` частей; остаток от деления достаётся последней. */
export function splitEvenly(total: number, count: number, currency: string): number[] {
  if (count <= 0) return [];
  const factor = 10 ** currencyDecimals(currency);
  const share = Math.floor(Math.round(total * factor) / count) / factor;
  const last = roundAmount(total - share * (count - 1), currency);
  return [...Array<number>(count - 1).fill(share), last];
}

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
