import { currencyDecimals, roundAmount } from '@/shared/lib/format/currency';

/** Поровну на `count` частей; остаток от деления достаётся последней. */
export function splitEvenly(total: number, count: number, currency: string): number[] {
  if (count <= 0) return [];
  const factor = 10 ** currencyDecimals(currency);
  const share = Math.floor(Math.round(total * factor) / count) / factor;
  const last = roundAmount(total - share * (count - 1), currency);
  return [...Array<number>(count - 1).fill(share), last];
}
