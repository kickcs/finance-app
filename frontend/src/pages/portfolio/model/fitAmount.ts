import { formatCurrency } from '@/shared/lib/format/currency';

/**
 * Сумма для центра кольца: полностью, пока помещается, иначе компактно («31,49 млн»). Ширина
 * дырки в кольце фиксирована, и длинная сумма приезжала бы обрезанной.
 */
export function fitAmount(amount: number, currency: string, maxChars: number): string {
  const full = formatCurrency(amount, currency);
  return full.length <= maxChars ? full : formatCurrency(amount, currency, { compact: true });
}
