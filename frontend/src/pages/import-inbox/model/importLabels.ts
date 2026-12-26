import type { ImportedTransaction } from '@/entities/imported-transaction';
import { formatCurrency } from '@/shared/lib/format/currency';
import { formatDate } from '@/shared/lib/format/date';

/**
 * Банк присылает мерчанта с обрубленным городом после `>`
 * (`ZOOMRAD P2P UZ2HU>TO`, `YANDEX EATS>Toshkent`) — в интерфейсе город не
 * нужен, а необрезанный разделитель ломает читаемость строки.
 */
export function cleanMerchantName(merchant: string | null | undefined): string {
  if (!merchant) return '';
  return merchant.split('>')[0].trim().replace(/\s+/g, ' ');
}

/** Название операции; без мерчанта — по направлению. */
export function importTitle(item: Pick<ImportedTransaction, 'merchant' | 'type'>): string {
  return cleanMerchantName(item.merchant) || (item.type === 'income' ? 'Пополнение' : 'Списание');
}

/** Время операции в строке: сегодня — «19:19», раньше — «вчера, 19:19» и «25 сен., 19:19». */
export function importTimeLabel(
  item: Pick<ImportedTransaction, 'occurred_at' | 'created_at'>,
): string {
  const date = new Date(item.occurred_at ?? item.created_at);
  const time = formatDate(date, { format: 'time' });
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysAgo = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (daysAgo === 0) return time;
  if (daysAgo === 1) return `вчера, ${time}`;
  return `${formatDate(date, { format: 'short' })}, ${time}`;
}

/** Сумма без кода своей валюты: он повторялся бы в каждой строке, а чужой важен. */
export function amountLabel(
  amount: number,
  currency: string,
  baseCurrency: string,
  options: { showSign?: boolean } = {},
): string {
  return formatCurrency(amount, currency, { ...options, showSymbol: currency !== baseCurrency });
}
