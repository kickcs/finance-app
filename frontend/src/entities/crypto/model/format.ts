import { formatCurrency, formatPercentage } from '@/shared/lib/format/currency';
import { getCachedNumberFormat } from '@/shared/lib/format/intlCache';
import type { CryptoPortfolio } from './types';

/** Прибыль и стоимость портфеля всегда в USD (ADR 0003). */
export function formatUsd(amount: number, options: { sign?: boolean; compact?: boolean } = {}) {
  return formatCurrency(amount, 'USD', { showSign: options.sign, compact: options.compact });
}

/**
 * Итог портфеля для показа: в основной валюте, а если курса USD к ней нет
 * или она сама USD — в долларах. Одно правило для портфеля, счетов и главной.
 */
export function portfolioTotal(
  portfolio: Pick<CryptoPortfolio, 'currency' | 'total_value' | 'total_usd_value'>,
): { amount: number; currency: string } {
  const { currency, total_value, total_usd_value } = portfolio;
  if (total_value === null || currency === 'USD') {
    return { amount: total_usd_value, currency: 'USD' };
  }
  return { amount: total_value, currency };
}

/** Цена мелких монет — доли цента: с двумя знаками она превратилась бы в «$0.00». */
export function formatUsdPrice(price: number): string {
  if (Math.abs(price) >= 1) return formatUsd(price);
  return getCachedNumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumSignificantDigits: 4,
  }).format(price);
}

export function formatProfitPercent(percent: number): string {
  return formatPercentage(percent, 1, true);
}

export type ProfitTone = 'profit' | 'loss' | 'flat';

/** Зелёный и красный в портфеле означают только прибыль и убыток. */
export function profitTone(value: number | null): ProfitTone {
  if (value === null || Math.abs(value) < 0.005) return 'flat';
  return value > 0 ? 'profit' : 'loss';
}

/** Классы текста для прибыли; без cn(): tailwind-merge принял бы размер вроде `text-h3` за цвет. */
export const PROFIT_TONE_TEXT: Readonly<Record<ProfitTone, string>> = {
  profit: 'text-success',
  loss: 'text-danger',
  flat: 'text-text-primary-light dark:text-text-primary-dark',
};
