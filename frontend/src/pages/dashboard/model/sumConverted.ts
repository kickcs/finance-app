import type { CurrencyConverter } from '@/entities/currency';

/** Суммы по валютам, сведённые в одну валюту. */
export function sumConverted(
  byCurrency: Record<string, number>,
  convert: CurrencyConverter,
): number {
  return Object.entries(byCurrency).reduce((sum, [currency, amount]) => {
    return sum + convert(amount, currency);
  }, 0);
}
