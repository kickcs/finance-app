import { getCurrencySymbol, isFiatCurrencyCode } from '@/shared/lib/format/currency';
import type { CryptoCurrency } from './types';

interface BalanceLike {
  currency: string;
  balance: number;
}

export interface TotalBalance {
  total: number;
  /** Криптовалюты без курса: в итог не вошли, а не посчитаны по курсу 1. */
  missingRates: string[];
  /** Самый старый курс среди учтённых криптовалют. */
  rateUpdatedAt: string | null;
}

/**
 * Итог балансов в валюте пользователя. Фиат — через `convertFiat`, криптовалюта — по курсу к
 * USD из справочника и дальше как доллары.
 */
export function sumBalances(
  balances: BalanceLike[],
  convertFiat: (amount: number, currency: string) => number,
  cryptoByCode: ReadonlyMap<string, CryptoCurrency>,
): TotalBalance {
  const byCurrency = new Map<string, number>();
  for (const { currency, balance } of balances) {
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + balance);
  }

  let total = 0;
  const missingRates: string[] = [];
  let rateUpdatedAt: string | null = null;
  for (const [currency, amount] of byCurrency) {
    if (isFiatCurrencyCode(currency)) {
      total += convertFiat(amount, currency);
      continue;
    }
    const crypto = cryptoByCode.get(currency);
    if (!crypto?.usd_rate) {
      if (amount !== 0) missingRates.push(currency);
      continue;
    }
    total += convertFiat(amount * crypto.usd_rate, 'USD');
    if (crypto.rate_updated_at && (!rateUpdatedAt || crypto.rate_updated_at < rateUpdatedAt)) {
      rateUpdatedAt = crypto.rate_updated_at;
    }
  }
  return { total, missingRates, rateUpdatedAt };
}

export function hasCryptoBalances(balances: BalanceLike[]): boolean {
  return balances.some((b) => !isFiatCurrencyCode(b.currency));
}

/** Время курса: сегодня — только часы, иначе с датой. */
export function formatRateTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, ${time}`;
}

/** Подпись к итогу: курс плавает, и пользователь должен видеть, на какой момент сумма. */
export function describeTotalBalance(total: TotalBalance, now = new Date()): string | null {
  const parts: string[] = [];
  if (total.missingRates.length > 0) {
    parts.push(`Итог неполный: нет курса ${total.missingRates.map(getCurrencySymbol).join(', ')}`);
  }
  if (total.rateUpdatedAt) {
    parts.push(`по курсу на ${formatRateTime(total.rateUpdatedAt, now)}`);
  }
  if (parts.length === 0) return null;
  const note = parts.join(' · ');
  return note.charAt(0).toUpperCase() + note.slice(1);
}
