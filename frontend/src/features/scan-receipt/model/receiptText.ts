import { getCachedDateFormat } from '@/shared/lib/format/intlCache';
import { formatCurrency, formatNumberWithSpaces } from '@/shared/lib/format/currency';
import { pluralize } from '@/shared/lib/format/pluralize';
import type { ReceiptCharge, ReceiptItem } from './types';

/** Сумма без знака валюты: в списке он повторялся бы в каждой строке. */
export function plainAmount(value: number, currency: string): string {
  return formatCurrency(value, currency, { showSymbol: false });
}

/** Число из чека или поля ввода: разряды пробелами, дробь через запятую. */
export function decimalText(value: number | string): string {
  const text = String(value);
  return text === '0' ? text : formatNumberWithSpaces(value).replace('.', ',');
}

/** «Кафе «Чинар», 29 декабря» */
export function receiptCaption(storeName: string | null, date: number): string {
  const day = getCachedDateFormat('ru-RU', { day: 'numeric', month: 'long' }).format(date);
  return `${storeName || 'Чек'}, ${day}`;
}

export function countItems(count: number): string {
  return `${count} ${pluralize(count, 'позиция', 'позиции', 'позиций')}`;
}

export function countPeople(count: number): string {
  return `${count} ${pluralize(count, 'человек', 'человека', 'человек')}`;
}

export function countDebts(count: number): string {
  return `${count} ${pluralize(count, 'долг', 'долга', 'долгов')}`;
}

/** «2 × 120 000»; у одной штуки пояснять нечего. */
export function quantityText(item: Pick<ReceiptItem, 'qty' | 'unitPrice'>): string | null {
  if (item.qty === 1) return null;
  return `${decimalText(item.qty)} × ${formatNumberWithSpaces(item.unitPrice)}`;
}

/** «Обслуживание 10%» */
export function chargeTitle(charge: ReceiptCharge): string {
  return charge.type === 'percent'
    ? `${charge.label} ${decimalText(charge.percent)}%`
    : charge.label;
}

export function itemName(item: Pick<ReceiptItem, 'name'>): string {
  return item.name.trim() || 'Без названия';
}

export interface ItemProblem {
  field: 'name' | 'price';
  text: string;
}

/** Что не так с позицией; `null` — всё в порядке. */
export function itemProblem(item: Pick<ReceiptItem, 'name' | 'unitPrice'>): ItemProblem | null {
  if (!item.name.trim()) return { field: 'name', text: 'Укажите название' };
  return item.unitPrice > 0 ? null : { field: 'price', text: 'Укажите цену' };
}
